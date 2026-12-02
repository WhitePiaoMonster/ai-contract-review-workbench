#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""合同评审制度工具的参考实现（仅标准库）。

用法：
    python tools/contract_review_policy_tool.py guidance '{"category_no": 5, "is_major": true, "report_level": "company"}'
    python tools/contract_review_policy_tool.py search '{"query": "担保"}'
    echo '{"category_no": 28}' | python tools/contract_review_policy_tool.py guidance

输出为 JSON（UTF-8）。本文件只读取 data/合同评审制度库.sqlite，不写入。
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path
from typing import Any

BASE = Path(__file__).resolve().parent.parent
DB_PATH = BASE / "data" / "合同评审制度库.sqlite"

APPROVAL_BASE = [
    "承办部门",
    "参评部门",
    "法律合规部门",
    "首席合规官",
    "分管领导",
    "总经理",
    "法定代表人",
]

RELATED_CLAUSES = [
    "CL-012", "CL-013", "CL-014", "CL-015", "CL-016", "CL-017", "CL-018",
    "CL-026", "CL-033", "CL-034", "CL-036", "CL-040",
]


def connect(path: Path | None = None) -> sqlite3.Connection:
    p = path or DB_PATH
    if not p.exists():
        raise FileNotFoundError(f"制度库不存在：{p}")
    conn = sqlite3.connect(str(p))
    conn.row_factory = sqlite3.Row
    return conn


def read_meta(conn: sqlite3.Connection) -> dict[str, str]:
    return {row["key"]: row["value"] for row in conn.execute("SELECT key, value FROM policy_meta")}


def read_rules(conn: sqlite3.Connection) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for row in conn.execute("SELECT rule_group, key, value FROM rules"):
        group = out.setdefault(row["rule_group"], {})
        try:
            group[row["key"]] = json.loads(row["value"])
        except (TypeError, json.JSONDecodeError):
            group[row["key"]] = row["value"]
    return out


def get_guidance(
    category_no: int,
    category_name: str | None = None,
    is_major: bool = False,
    involves_guarantee: bool = False,
    report_level: str = "none",
    method_preference: str = "auto",
    db_path: Path | None = None,
) -> dict[str, Any]:
    if not isinstance(category_no, int) or not 0 <= category_no <= 37:
        raise ValueError("category_no 必须是 0–37 的整数")
    if report_level not in ("none", "company", "group"):
        raise ValueError("report_level 必须是 none/company/group")
    if method_preference not in ("auto", "online", "meeting"):
        raise ValueError("method_preference 必须是 auto/online/meeting")

    conn = connect(db_path)
    try:
        row = conn.execute(
            "SELECT * FROM responsibility_matrix WHERE category_no = ?", (category_no,)
        ).fetchone()
        if row is None:
            raise ValueError(f"未找到合同类别 {category_no}")

        rules = read_rules(conn)
        meeting_rules = rules.get("meeting", {})
        online_rules = rules.get("online", {})
        archival = rules.get("archival", {})
        escalation = rules.get("escalation", {})
        accountability = rules.get("accountability", {})

        rule_meeting = row["review_default"] == "meeting_required"
        trigger = rule_meeting or is_major or involves_guarantee
        conflicts: list[str] = []
        if method_preference == "online" and trigger:
            conflicts.append("制度要求先召开评审会，不能仅以线上评审替代（第十七条）")

        meeting = method_preference == "meeting" or trigger
        if conflicts:
            meeting = True

        reasons: list[str] = []
        if rule_meeting:
            reasons.append("该合同类别属于制度明确要求先召开评审会的重大经济合同（第十七条）")
        if involves_guarantee:
            reasons.append("涉及资产抵押、质押、担保或再担保，属于应先召开评审会的重大经济合同（第十七条）")
        if is_major:
            reasons.append("属于重大、复杂、存在争议或潜在违约风险的合同，应先召开评审会研究（第十七条）")
        if method_preference == "meeting" and not trigger:
            reasons.append("用户选择召开评审会；制度允许分管领导或首席合规官决定增加评审安排")

        approval = list(APPROVAL_BASE)
        if report_level == "company":
            approval.append("上报公司审批")
        elif report_level == "group":
            approval.append("上报集团公司/股份公司审批")

        if report_level == "none":
            process = [
                dict(r) for r in conn.execute("SELECT * FROM process_steps WHERE step <= 8 ORDER BY step")
            ]
        else:
            process = [dict(r) for r in conn.execute("SELECT * FROM process_steps ORDER BY step")]

        checklist = [dict(r) for r in conn.execute("SELECT * FROM review_checklist ORDER BY seq")]

        citation_ids = list(RELATED_CLAUSES)
        placeholders = ",".join("?" for _ in citation_ids)
        citations = [
            dict(r)
            for r in conn.execute(
                f"SELECT id, article, topic, text FROM clauses WHERE id IN ({placeholders})", citation_ids
            )
        ]
        order = {cid: i for i, cid in enumerate(citation_ids)}
        citations.sort(key=lambda c: order.get(c["id"], 99))

        meta = read_meta(conn)
        return {
            "required": True,
            "method": "meeting+online" if meeting else "online",
            "method_label": "会议评审 + 线上流程" if meeting else "线上评审",
            "meeting_reasons": reasons,
            "lead_role": row["lead_role"],
            "participants_rule": meeting_rules.get(
                "participants_rule",
                "参评部门按责任矩阵确定；分管领导或首席合规官可增减。",
            ),
            "approval_path": approval,
            "timeline": {
                "meeting_materials_working_days": meeting_rules.get("materials_lead_time_working_days") if meeting else None,
                "online_signoff_working_days": online_rules.get("signoff_working_days", 3),
                "archive_working_days": archival.get("after_signing_working_days", 5),
            },
            "checklist": checklist,
            "process": process,
            "rules": {
                "meeting": meeting_rules,
                "online": online_rules,
                "archival": archival,
                "escalation": escalation,
                "accountability": accountability,
            },
            "conflicts": conflicts,
            "citations": citations,
            "disclaimer": meta.get(
                "disclaimer",
                "本指引用于流程准备，不构成法律意见；具体执行以公司正式制度为准。",
            ),
            "meta": {
                "policy_version": meta.get("version", "2026 版"),
                "desensitized": meta.get("desensitized", "true") == "true",
                "generated_at": meta.get("extracted_at", ""),
                "category_no": category_no,
                "category": category_name or row["category"],
                "report_level": report_level,
                "method_preference": method_preference,
                "is_major": bool(is_major),
                "involves_guarantee": bool(involves_guarantee),
            },
        }
    finally:
        conn.close()


def search_clauses(
    query: str,
    article: str | None = None,
    tags: list[str] | None = None,
    limit: int = 5,
    db_path: Path | None = None,
) -> list[dict[str, Any]]:
    limit = max(1, min(int(limit), 20))
    conn = connect(db_path)
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM clauses ORDER BY id")]
        q = (query or "").strip().lower()
        tags = tags or []
        out: list[dict[str, Any]] = []
        for row in rows:
            haystack = " ".join(
                str(row.get(k, "")) for k in ("article", "topic", "text", "tags")
            ).lower()
            if q and q not in haystack:
                continue
            if article and article != row.get("article"):
                continue
            row_tags = json.loads(row.get("tags") or "[]")
            if tags and not all(t in row_tags for t in tags):
                continue
            row["tags"] = row_tags
            out.append(row)
            if len(out) >= limit:
                break
        return out
    finally:
        conn.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="合同评审制度工具（参考实现）")
    parser.add_argument("tool", choices=["guidance", "search"])
    parser.add_argument("payload", nargs="?", help="JSON 参数；省略则从 stdin 读取")
    args = parser.parse_args(argv)
    raw = args.payload
    if raw is None:
        raw = sys.stdin.read()
    try:
        params = json.loads(raw or "{}")
    except json.JSONDecodeError as e:
        print(json.dumps({"error": "INVALID_JSON", "message": str(e)}, ensure_ascii=False))
        return 2

    try:
        if args.tool == "guidance":
            result = get_guidance(**params)
        else:
            result = search_clauses(**params)
    except (ValueError, FileNotFoundError) as e:
        print(json.dumps({"error": "TOOL_ERROR", "message": str(e)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
