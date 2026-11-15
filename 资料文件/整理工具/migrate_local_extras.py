#!/usr/bin/env python3
"""迁移稀疏副本未包含、但主项目额外存在的本地文件。

默认只做 dry-run 并打印计划；只有显式传入 --apply 才会移动文件。
脚本只做文件/目录移动，不读取文件内容，不删除、不覆盖、不递归删除。
"""

from __future__ import annotations

import argparse
import os
import sys
from dataclasses import dataclass
from pathlib import Path


PORTFOLIO = "AI合同审查工作台_面试作品集"
RUN_DIR = "运行文件"
MATERIALS_DIR = "资料文件"
DELIVERY_DIR = "交付包"
FORBIDDEN_TOP_LEVEL = {
    ".git",
    ".local",
    "Workflow-law_check-draft-5848",
    "公司制度",
}


class MigrationError(Exception):
    """预检失败；此时尚未修改任何文件。"""


@dataclass(frozen=True)
class MovePlan:
    kind: str
    label: str
    source: Path
    target: Path


def _relative(root: Path, path: Path) -> str:
    try:
        return str(path.relative_to(root))
    except ValueError:
        return str(path)


def _resolve_existing(path: Path) -> Path:
    try:
        return path.resolve(strict=True)
    except OSError as exc:
        raise MigrationError(f"无法解析源路径 {path}: {exc}") from exc


def _resolve_target(path: Path) -> Path:
    try:
        return path.resolve(strict=False)
    except OSError as exc:
        raise MigrationError(f"无法解析目标路径 {path}: {exc}") from exc


def _check_inside(root: Path, path: Path, label: str) -> None:
    try:
        path.relative_to(root)
    except ValueError as exc:
        raise MigrationError(f"{label}越出项目根目录: {path}") from exc


def _check_not_forbidden(root: Path, path: Path, label: str) -> None:
    try:
        relative = path.relative_to(root)
    except ValueError as exc:
        raise MigrationError(f"{label}越出项目根目录: {path}") from exc
    if relative.parts and relative.parts[0] in FORBIDDEN_TOP_LEVEL:
        raise MigrationError(f"{label}位于禁止移动的目录: {path}")


def _add_plan(plans: list[MovePlan], kind: str, label: str, source: Path, target: Path, root: Path) -> None:
    if not source.exists() and not source.is_symlink():
        return
    if source.is_symlink():
        raise MigrationError(f"不允许移动符号链接/联接: {source}")
    resolved_source = _resolve_existing(source)
    _check_inside(root, resolved_source, "源路径")
    _check_not_forbidden(root, resolved_source, "源路径")

    resolved_target = _resolve_target(target)
    _check_inside(root, resolved_target, "目标路径")
    _check_not_forbidden(root, resolved_target, "目标路径")

    if resolved_source == resolved_target:
        raise MigrationError(f"源与目标相同: {source}")
    if os.path.lexists(resolved_target):
        raise MigrationError(f"目标已存在，拒绝覆盖: {target}")
    if os.path.lexists(resolved_target.parent) and not resolved_target.parent.is_dir():
        raise MigrationError(f"目标父路径不是目录: {resolved_target.parent}")

    plans.append(MovePlan(kind=kind, label=label, source=source, target=target))


def _iter_tree_files(source: Path) -> list[Path]:
    files: list[Path] = []
    for dirpath, dirnames, filenames in os.walk(source, topdown=True, followlinks=False):
        current = Path(dirpath)
        for dirname in list(dirnames):
            candidate = current / dirname
            if candidate.is_symlink():
                raise MigrationError(f"SDLC 中含符号链接/联接，拒绝迁移: {candidate}")
        for filename in filenames:
            candidate = current / filename
            if candidate.is_symlink():
                raise MigrationError(f"SDLC 中含符号链接/联接，拒绝迁移: {candidate}")
            if candidate.is_file():
                files.append(candidate)
    return files


def build_plans(root: Path) -> list[MovePlan]:
    plans: list[MovePlan] = []
    portfolio = root / PORTFOLIO
    run_dir = root / RUN_DIR
    materials = root / MATERIALS_DIR
    delivery = root / DELIVERY_DIR

    _add_plan(
        plans,
        "目录",
        "制度数据（整目录字节不变）",
        portfolio / "data",
        run_dir / "data",
        root,
    )

    for name in ("contract_review_policy_tool.py", "contract_review_policy_tool.json", "README.md"):
        _add_plan(
            plans,
            "文件",
            "作品集 Tool 额外文件",
            portfolio / "tools" / name,
            run_dir / "tools" / name,
            root,
        )

    _add_plan(
        plans,
        "目录",
        "合同评审流程指引 Skill",
        portfolio / "skills" / "合同评审流程指引",
        run_dir / "skills" / "合同评审流程指引",
        root,
    )

    old_sdlc = root / "SDLC"
    if os.path.lexists(old_sdlc):
        if old_sdlc.is_symlink():
            raise MigrationError(f"旧 SDLC 是符号链接/联接，拒绝迁移: {old_sdlc}")
        if not old_sdlc.is_dir():
            raise MigrationError(f"旧 SDLC 不是目录，拒绝迁移: {old_sdlc}")
        for source in _iter_tree_files(old_sdlc):
            relative = source.relative_to(old_sdlc)
            _add_plan(
                plans,
                "文件",
                "旧 SDLC 未迁稿",
                source,
                materials / "SDLC" / relative,
                root,
            )

    for source in sorted(root.glob("TASK-*.md")):
        if source.is_file():
            _add_plan(
                plans,
                "文件",
                "根任务/验收记录未迁稿",
                source,
                materials / "开发任务与验收记录" / source.name,
                root,
            )

    _add_plan(
        plans,
        "文件",
        "示例合同",
        portfolio / "demo" / "示例合同.md",
        portfolio / "assets" / "示例合同.md",
        root,
    )

    for source in sorted(root.glob("image*.png")):
        if source.is_file():
            _add_plan(
                plans,
                "文件",
                "根目录参考截图",
                source,
                materials / "参考资料" / source.name,
                root,
            )

    for source in sorted(root.glob("*.zip")):
        if source.is_file():
            _add_plan(
                plans,
                "文件",
                "旧根交付 zip",
                source,
                delivery / source.name,
                root,
            )

    return plans


def preflight(root: Path, plans: list[MovePlan]) -> None:
    if not plans:
        return
    seen_targets: dict[str, Path] = {}
    for plan in plans:
        target_key = os.path.normcase(str(plan.target.resolve(strict=False)))
        if target_key in seen_targets:
            raise MigrationError(
                f"多个源映射到同一目标，拒绝执行: {plan.target} 与 {seen_targets[target_key]}"
            )
        seen_targets[target_key] = plan.target


def print_plan(root: Path, plans: list[MovePlan], apply: bool) -> None:
    mode = "apply" if apply else "dry-run（未修改）"
    print(f"模式：{mode}")
    print(f"项目根：{root}")
    if not plans:
        print("没有发现需要迁移的额外文件。")
        return
    print(f"计划移动 {len(plans)} 项：")
    for index, plan in enumerate(plans, 1):
        print(
            f"{index:02d}. [{plan.kind}] {plan.label}: "
            f"{_relative(root, plan.source)} -> {_relative(root, plan.target)}"
        )


def apply_plans(root: Path, plans: list[MovePlan]) -> None:
    for plan in plans:
        parent = plan.target.parent
        parent.mkdir(parents=True, exist_ok=True)
        if os.path.lexists(plan.target):
            raise MigrationError(f"移动前发现目标已存在，停止: {plan.target}")
        try:
            os.rename(plan.source, plan.target)
        except OSError as exc:
            raise MigrationError(
                f"移动失败（未回滚已完成的移动，未删除任何文件）: {plan.source} -> {plan.target}: {exc}"
            ) from exc
        print(f"已移动：{_relative(root, plan.source)} -> {_relative(root, plan.target)}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="迁移主项目额外文件；默认 dry-run，必须显式 --apply 才移动。"
    )
    parser.add_argument("--root", required=True, help="项目根目录（必须已存在）")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--apply", action="store_true", help="确认执行移动")
    group.add_argument("--dry-run", action="store_true", help="仅打印计划（默认）")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    try:
        root = Path(args.root).expanduser().resolve(strict=True)
    except OSError as exc:
        print(f"错误：项目根不可解析: {exc}", file=sys.stderr)
        return 2
    if not root.is_dir():
        print(f"错误：项目根不是目录: {root}", file=sys.stderr)
        return 2

    try:
        plans = build_plans(root)
        preflight(root, plans)
        print_plan(root, plans, args.apply)
        if not args.apply or not plans:
            if plans:
                print("dry-run 未修改任何文件。确认后使用 --apply。")
            return 0
        apply_plans(root, plans)
        print(f"完成：移动 {len(plans)} 项。未删除、未覆盖任何文件。")
        return 0
    except MigrationError as exc:
        print(f"预检/移动失败：{exc}", file=sys.stderr)
        print("未开始移动，或失败前只完成了已打印的移动；未删除、未覆盖任何文件。", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
