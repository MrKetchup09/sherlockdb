"""High-performance character offset <-> line/column mapper and token span locator."""

from __future__ import annotations

from bisect import bisect_right
import re
from typing import Optional
from sqlglot.tokens import Token, Tokenizer
from sqlglot import Dialects

from app.models.schema import SourceLocation


class SourceMap:
    """Maps 0-based character offsets in raw SQL text to 1-based (line, col) and snippets."""

    def __init__(self, sql: str) -> None:
        self.sql = sql
        self.length = len(sql)
        self.line_starts: list[int] = [0]
        for idx, ch in enumerate(sql):
            if ch == "\n":
                self.line_starts.append(idx + 1)

    def offset_to_line_col(self, offset: int) -> tuple[int, int]:
        clamped = max(0, min(offset, self.length))
        line_idx = bisect_right(self.line_starts, clamped) - 1
        line_start = self.line_starts[line_idx]
        return (line_idx + 1, (clamped - line_start) + 1)

    def location(self, start_offset: int, end_offset: int, max_snippet: int = 2400) -> SourceLocation:
        s = max(0, min(start_offset, self.length))
        e = max(s, min(end_offset, self.length))
        # Trim trailing whitespace/semicolons gently if needed, but keep meaningful text
        while e > s and self.sql[e - 1] in (" ", "\t", "\r", "\n"):
            e -= 1
        while s < e and self.sql[s] in (" ", "\t", "\r", "\n"):
            s += 1
        if e <= s and self.length > 0:
            e = min(self.length, s + 1)

        start_line, start_col = self.offset_to_line_col(s)
        # end_col is inclusive 1-based position of last char (or start_col if empty)
        end_pos = max(s, e - 1)
        end_line, end_col = self.offset_to_line_col(end_pos)

        snippet = self.sql[s:e]
        if len(snippet) > max_snippet:
            snippet = snippet[: max_snippet - 20] + "\n/* ... truncated ... */"

        return SourceLocation(
            start_line=start_line,
            start_col=start_col,
            end_line=end_line,
            end_col=end_col,
            start_offset=s,
            end_offset=e,
            sql_snippet=snippet,
        )


def split_sql_statements_with_offsets(sql: str, base_offset: int = 0) -> list[tuple[str, int]]:
    """
    Splits a SQL block into individual statements by semicolon `;` while respecting:
    - Single-quoted strings '...'
    - Double-quoted identifiers "..."
    - Bracketed identifiers [...]
    - Backtick identifiers `...`
    - Dollar-quoted PostgreSQL blocks $$...$$ or $tag$...$tag$
    - Single-line comments --... and //...
    - Multi-line comments /* ... */
    - Nested parentheses (...) and BEGIN ... END procedural blocks (when applicable)
    Returns list of (statement_text, absolute_start_offset).
    """
    results: list[tuple[str, int]] = []
    n = len(sql)
    i = 0
    stmt_start = 0
    paren_depth = 0
    begin_depth = 0

    word_re = re.compile(r"[A-Za-z_][A-Za-z0-9_$#]*")

    while i < n:
        ch = sql[i]

        # Line comment --
        if ch == "-" and i + 1 < n and sql[i + 1] == "-":
            nl = sql.find("\n", i + 2)
            i = n if nl == -1 else nl + 1
            continue

        # Block comment /* ... */
        if ch == "/" and i + 1 < n and sql[i + 1] == "*":
            end_c = sql.find("*/", i + 2)
            i = n if end_c == -1 else end_c + 2
            continue

        # MySQL # line comment (only when not T-SQL #temp identifier)
        # Keep # intact as identifier start; don't skip line so T-SQL #temp works cleanly.

        # Single-quoted string
        if ch == "'":
            i += 1
            while i < n:
                if sql[i] == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        i += 2
                        continue
                    i += 1
                    break
                if sql[i] == "\\" and i + 1 < n:
                    i += 2
                    continue
                i += 1
            continue

        # Double-quoted identifier
        if ch == '"':
            i += 1
            while i < n:
                if sql[i] == '"':
                    if i + 1 < n and sql[i + 1] == '"':
                        i += 2
                        continue
                    i += 1
                    break
                i += 1
            continue

        # Bracketed identifier [...]
        if ch == "[":
            end_b = sql.find("]", i + 1)
            i = n if end_b == -1 else end_b + 1
            continue

        # Backtick identifier `...`
        if ch == "`":
            end_bt = sql.find("`", i + 1)
            i = n if end_bt == -1 else end_bt + 1
            continue

        # Dollar-quoted string $tag$...$tag$
        if ch == "$":
            m_tag = re.match(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$", sql[i:])
            if m_tag:
                tag = m_tag.group(0)
                end_tag = sql.find(tag, i + len(tag))
                i = n if end_tag == -1 else end_tag + len(tag)
                continue

        if ch == "(":
            paren_depth += 1
            i += 1
            continue
        if ch == ")":
            paren_depth = max(0, paren_depth - 1)
            i += 1
            continue

        # Track BEGIN ... END depth for procedural blocks only at top paren depth
        if paren_depth == 0 and (ch.isalpha() or ch == "_"):
            m_w = word_re.match(sql, i)
            if m_w:
                word = m_w.group(0).upper()
                # Avoid BEGIN TRANSACTION / BEGIN WORK / BEGIN TRAN incrementing procedural depth
                if word == "BEGIN":
                    rest = sql[m_w.end() :].lstrip()
                    next_m = word_re.match(rest)
                    next_w = next_m.group(0).upper() if next_m else ""
                    if next_w not in ("TRAN", "TRANSACTION", "WORK", "ISOLATION", "DISTRIBUTED"):
                        # Check previous word isn't END
                        begin_depth += 1
                elif word == "END" and begin_depth > 0:
                    # Check not END IF / END LOOP / END CASE
                    rest = sql[m_w.end() :].lstrip()
                    next_m = word_re.match(rest)
                    next_w = next_m.group(0).upper() if next_m else ""
                    if next_w not in ("IF", "LOOP", "CASE", "WHILE", "FOR", "REPEAT"):
                        begin_depth = max(0, begin_depth - 1)
                i = m_w.end()
                continue

        if ch == ";" and paren_depth == 0 and begin_depth == 0:
            chunk = sql[stmt_start : i + 1]
            if chunk.strip() and not _is_comments_only(chunk):
                results.append((chunk, base_offset + stmt_start))
            stmt_start = i + 1
            i += 1
            continue

        i += 1

    tail = sql[stmt_start:]
    if tail.strip() and not _is_comments_only(tail):
        results.append((tail, base_offset + stmt_start))

    return results


def _is_comments_only(text: str) -> bool:
    cleaned = re.sub(r"/\*[\s\S]*?\*/", "", text)
    cleaned = re.sub(r"--[^\n]*", "", cleaned)
    return len(cleaned.strip(" \t\r\n;")) == 0


class TokenSpanLocator:
    """Finds exact token-aligned character spans within a statement."""

    def __init__(self, stmt_sql: str, base_offset: int, sqlglot_dialect: str, source_map: SourceMap) -> None:
        self.stmt_sql = stmt_sql
        self.base_offset = base_offset
        self.source_map = source_map
        self.tokens: list[Token] = []
        self._used_table_spans: set[tuple[int, int]] = set()
        self._used_func_spans: set[tuple[int, int]] = set()
        self._used_subquery_spans: set[tuple[int, int]] = set()
        try:
            dialect_obj = Dialects(sqlglot_dialect) if sqlglot_dialect in Dialects.__members__.values() else sqlglot_dialect
            self.tokens = Tokenizer().tokenize(stmt_sql) if not dialect_obj else self._tokenize_dialect(stmt_sql, sqlglot_dialect)
        except Exception:
            try:
                self.tokens = Tokenizer().tokenize(stmt_sql)
            except Exception:
                self.tokens = []

    @staticmethod
    def _tokenize_dialect(stmt_sql: str, sqlglot_dialect: str) -> list[Token]:
        from sqlglot.dialects import Dialect
        d = Dialect.get_or_raise(sqlglot_dialect)
        return d.tokenize(stmt_sql)

    def full_location(self) -> SourceLocation:
        return self.source_map.location(self.base_offset, self.base_offset + len(self.stmt_sql))

    def locate_identifier_sequence(
        self,
        parts: list[str],
        alias: Optional[str] = None,
        mark_used: bool = True,
        after_local_offset: int = 0,
    ) -> SourceLocation:
        """
        Finds a multi-part identifier like [srv].[db].[dbo].[Table] AS alias or schema.table@dblink
        in the statement's token stream and returns its exact SourceLocation.
        """
        clean_parts = [p for p in parts if p]
        if not clean_parts:
            return self.full_location()

        target_last = clean_parts[-1].lower()
        n_tok = len(self.tokens)

        for idx, tok in enumerate(self.tokens):
            if tok.start < after_local_offset:
                continue
            tok_text_low = tok.text.lower().strip("[]\"`")
            if tok_text_low != target_last and not tok_text_low.endswith(target_last):
                continue

            # Walk backward across dots/qualifiers if multi-part
            start_idx = idx
            p_pos = len(clean_parts) - 2
            cur = idx
            while p_pos >= 0 and cur >= 2:
                # Check dot or .. (T-SQL db..table)
                prev_tok = self.tokens[cur - 1]
                if prev_tok.text == ".":
                    cand_idx = cur - 2
                    if cand_idx >= 0 and self.tokens[cand_idx].text == ".":
                        # empty schema db..table
                        cur = cand_idx
                        continue
                    if cand_idx >= 0 and self.tokens[cand_idx].text.lower().strip("[]\"`") == clean_parts[p_pos].lower().strip("[]\"`"):
                        start_idx = cand_idx
                        cur = cand_idx
                        p_pos -= 1
                        continue
                break

            end_idx = idx
            # Check trailing @dblink in Oracle
            if end_idx + 2 < n_tok and self.tokens[end_idx + 1].text == "@":
                end_idx += 2
                if end_idx + 2 < n_tok and self.tokens[end_idx + 1].text == ".":
                    end_idx += 2

            # Check trailing alias (`AS alias` or `alias`)
            if alias:
                alias_low = alias.lower().strip("[]\"`")
                if end_idx + 2 < n_tok and self.tokens[end_idx + 1].text.upper() == "AS" and self.tokens[end_idx + 2].text.lower().strip("[]\"`") == alias_low:
                    end_idx += 2
                elif end_idx + 1 < n_tok and self.tokens[end_idx + 1].text.lower().strip("[]\"`") == alias_low:
                    end_idx += 1

            local_start = self._expand_open_quote(self.tokens[start_idx].start)
            local_end = self._expand_close_quote(self.tokens[end_idx].end + 1)
            span_key = (local_start, local_end)
            if mark_used and span_key in self._used_table_spans:
                continue
            if mark_used:
                self._used_table_spans.add(span_key)
            return self.source_map.location(self.base_offset + local_start, self.base_offset + local_end)

        # Fallback regex search in statement text
        pattern = re.escape(clean_parts[-1])
        for m in re.finditer(pattern, self.stmt_sql, flags=re.IGNORECASE):
            span_key = (m.start(), m.end())
            if not mark_used or span_key not in self._used_table_spans:
                if mark_used:
                    self._used_table_spans.add(span_key)
                return self.source_map.location(self.base_offset + m.start(), self.base_offset + m.end())

        return self.full_location()

    def locate_cte(self, cte_name: str) -> SourceLocation:
        """Locates `cte_name [(cols)] AS ( ... )` in the statement."""
        name_low = cte_name.lower().strip("[]\"`")
        n_tok = len(self.tokens)
        for idx, tok in enumerate(self.tokens):
            if tok.text.lower().strip("[]\"`") != name_low:
                continue
            # Look ahead for AS (
            scan = idx + 1
            # Optional column list (col1, col2)
            if scan < n_tok and self.tokens[scan].text == "(":
                scan = self._match_closing_paren(scan) + 1
            if scan + 1 < n_tok and self.tokens[scan].text.upper() == "AS" and self.tokens[scan + 1].text == "(":
                close_idx = self._match_closing_paren(scan + 1)
                local_start = self._expand_open_quote(tok.start)
                local_end = self.tokens[close_idx].end + 1
                return self.source_map.location(self.base_offset + local_start, self.base_offset + local_end)
        return self.locate_identifier_sequence([cte_name], mark_used=False)

    def locate_subquery(self, alias: Optional[str] = None, hint_text: Optional[str] = None) -> SourceLocation:
        """Locates `( SELECT ... ) [AS alias]` balanced subquery block."""
        n_tok = len(self.tokens)
        for idx, tok in enumerate(self.tokens):
            if tok.text != "(":
                continue
            if idx + 1 >= n_tok or self.tokens[idx + 1].text.upper() not in ("SELECT", "WITH", "VALUES"):
                continue
            # Skip if this `(` belongs to a CTE `AS (`
            if idx >= 2 and self.tokens[idx - 1].text.upper() == "AS":
                # Check if preceded by WITH or comma in CTE header; heuristic check:
                prev2 = self.tokens[idx - 2].text.upper()
                if prev2 != ")" or self._is_cte_paren(idx):
                    if self._is_cte_as_paren(idx):
                        continue

            close_idx = self._match_closing_paren(idx)
            end_idx = close_idx
            if alias:
                alias_low = alias.lower().strip("[]\"`")
                if close_idx + 2 < n_tok and self.tokens[close_idx + 1].text.upper() == "AS" and self.tokens[close_idx + 2].text.lower().strip("[]\"`") == alias_low:
                    end_idx = close_idx + 2
                elif close_idx + 1 < n_tok and self.tokens[close_idx + 1].text.lower().strip("[]\"`") == alias_low:
                    end_idx = close_idx + 1
                else:
                    continue

            local_start = tok.start
            local_end = self._expand_close_quote(self.tokens[end_idx].end + 1)
            span_key = (local_start, local_end)
            if span_key in self._used_subquery_spans:
                continue
            if hint_text:
                sub_slice = self.stmt_sql[local_start:local_end].lower()
                if hint_text.lower() not in sub_slice:
                    continue
            self._used_subquery_spans.add(span_key)
            return self.source_map.location(self.base_offset + local_start, self.base_offset + local_end)

        return self.full_location()

    def locate_join_around(self, target_loc: SourceLocation) -> SourceLocation:
        """
        Given the location of the joined table/subquery, expands backwards to the JOIN/APPLY keyword
        and forwards through the ON/USING clause.
        """
        local_target_start = max(0, target_loc.start_offset - self.base_offset)
        local_target_end = max(local_target_start, target_loc.end_offset - self.base_offset)

        join_keywords = {"JOIN", "APPLY"}
        join_modifiers = {"INNER", "LEFT", "RIGHT", "FULL", "OUTER", "CROSS", "NATURAL", "STRAIGHT_JOIN", "SEMI", "ANTI", "LATERAL", "GLOBAL", "ANY", "ALL", "ASOF"}
        clause_boundaries = {
            "INNER", "LEFT", "RIGHT", "FULL", "CROSS", "JOIN", "OUTER", "STRAIGHT_JOIN",
            "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "UNION", "INTERSECT",
            "EXCEPT", "WINDOW", "QUALIFY", "CONNECT", "START", "RETURNING", "INTO", "WHEN",
            "SET", "VALUES", "OPTION", "FOR",
        }

        # Find token right at or before local_target_start
        target_tok_idx = 0
        for idx, tok in enumerate(self.tokens):
            if tok.start <= local_target_start:
                target_tok_idx = idx
            else:
                break

        # Walk backwards to find JOIN / APPLY / STRAIGHT_JOIN
        join_start_idx = target_tok_idx
        for back in range(target_tok_idx, max(-1, target_tok_idx - 8), -1):
            w = self.tokens[back].text.upper()
            if w in join_keywords or w == "STRAIGHT_JOIN":
                join_start_idx = back
                while join_start_idx > 0 and self.tokens[join_start_idx - 1].text.upper() in join_modifiers:
                    join_start_idx -= 1
                break

        # Walk forward from local_target_end through ON / USING condition at same paren depth
        end_tok_idx = target_tok_idx
        for idx, tok in enumerate(self.tokens):
            if tok.end + 1 <= local_target_end:
                end_tok_idx = idx

        scan = end_tok_idx + 1
        n_tok = len(self.tokens)
        # Skip optional table hints like WITH (NOLOCK)
        if scan < n_tok and self.tokens[scan].text.upper() == "WITH":
            if scan + 1 < n_tok and self.tokens[scan + 1].text == "(":
                scan = self._match_closing_paren(scan + 1) + 1
        elif scan < n_tok and self.tokens[scan].text == "(":
            scan = self._match_closing_paren(scan) + 1

        if scan < n_tok and self.tokens[scan].text.upper() in ("ON", "USING"):
            depth = 0
            scan += 1
            while scan < n_tok:
                t = self.tokens[scan]
                tu = t.text.upper()
                if t.text == "(":
                    depth += 1
                elif t.text == ")":
                    if depth == 0:
                        break
                    depth -= 1
                elif depth == 0 and (tu in clause_boundaries or t.text in (";", ",")):
                    break
                end_tok_idx = scan
                scan += 1

        local_start = self.tokens[join_start_idx].start if self.tokens else local_target_start
        local_end = max(local_target_end, (self.tokens[end_tok_idx].end + 1) if self.tokens else local_target_end)
        return self.source_map.location(self.base_offset + local_start, self.base_offset + local_end)

    def locate_function_call(self, func_name: str) -> SourceLocation:
        """Locates ` [schema.]func_name(...) ` in the statement token stream."""
        parts = [p for p in func_name.split(".") if p]
        last_low = parts[-1].lower().strip("[]\"`")
        n_tok = len(self.tokens)
        for idx, tok in enumerate(self.tokens):
            if tok.text.lower().strip("[]\"`") != last_low:
                continue
            if idx + 1 >= n_tok or self.tokens[idx + 1].text != "(":
                continue
            start_idx = idx
            if len(parts) > 1 and idx >= 2 and self.tokens[idx - 1].text == ".":
                start_idx = idx - 2
            close_idx = self._match_closing_paren(idx + 1)
            end_idx = close_idx
            # Check OVER (...) window specification!
            if end_idx + 1 < n_tok and self.tokens[end_idx + 1].text.upper() == "OVER":
                if end_idx + 2 < n_tok and self.tokens[end_idx + 2].text == "(":
                    end_idx = self._match_closing_paren(end_idx + 2)
                elif end_idx + 2 < n_tok:
                    end_idx = end_idx + 2

            local_start = self._expand_open_quote(self.tokens[start_idx].start)
            local_end = self.tokens[end_idx].end + 1
            span_key = (local_start, local_end)
            if span_key in self._used_func_spans:
                continue
            self._used_func_spans.add(span_key)
            return self.source_map.location(self.base_offset + local_start, self.base_offset + local_end)
        return self.locate_identifier_sequence(parts, mark_used=False)

    def locate_text_fragment(self, fragment: str) -> SourceLocation:
        frag = fragment.strip()
        if not frag:
            return self.full_location()
        pos = self.stmt_sql.lower().find(frag.lower())
        if pos != -1:
            return self.source_map.location(self.base_offset + pos, self.base_offset + pos + len(frag))
        return self.full_location()

    def _match_closing_paren(self, open_idx: int) -> int:
        depth = 0
        n_tok = len(self.tokens)
        for i in range(open_idx, n_tok):
            if self.tokens[i].text == "(":
                depth += 1
            elif self.tokens[i].text == ")":
                depth -= 1
                if depth == 0:
                    return i
        return n_tok - 1

    def _is_cte_as_paren(self, paren_idx: int) -> bool:
        # True if `WITH [RECURSIVE] name [(...)] AS (` or `, name [(...)] AS (`
        if paren_idx < 2 or self.tokens[paren_idx - 1].text.upper() != "AS":
            return False
        check = paren_idx - 2
        if check >= 0 and self.tokens[check].text == ")":
            # Walk back matching `(`
            depth = 0
            for j in range(check, -1, -1):
                if self.tokens[j].text == ")":
                    depth += 1
                elif self.tokens[j].text == "(":
                    depth -= 1
                    if depth == 0:
                        check = j - 1
                        break
        if check >= 1:
            prev_word = self.tokens[check - 1].text.upper()
            if prev_word in ("WITH", "RECURSIVE", ","):
                return True
        return False

    def _is_cte_paren(self, paren_idx: int) -> bool:
        return self._is_cte_as_paren(paren_idx)

    def _expand_open_quote(self, pos: int) -> int:
        if pos > 0 and self.stmt_sql[pos - 1] in ("[", '"', "`"):
            return pos - 1
        # Also include leading # / ## / @ for T-SQL temp tables or variables if tokenized separately
        while pos > 0 and self.stmt_sql[pos - 1] in ("#", "@"):
            pos -= 1
        return pos

    def _expand_close_quote(self, pos: int) -> int:
        if pos < len(self.stmt_sql) and self.stmt_sql[pos] in ("]", '"', "`"):
            return pos + 1
        return pos
