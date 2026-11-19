#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build Word/PDF portfolio documents from Markdown."""
import os, re, shutil, subprocess, sys, tempfile
from pathlib import Path
from base64 import b64encode

from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
TMP = Path(tempfile.gettempdir())
ASSETS = ROOT / "assets"

INK = RGBColor(0x1B, 0x2A, 0x24)
INK2 = RGBColor(0x44, 0x53, 0x4B)
MUTED = RGBColor(0x6F, 0x7A, 0x72)
PINE = RGBColor(0x1F, 0x4A, 0x3D)
BRASS = RGBColor(0xA6, 0x7C, 0x3D)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
LINE = "D8D1C0"
PINE_HEX = "1F4A3D"
PAPER_HEX = "FBF8F0"
SOFT_HEX = "F5F1E7"

SANS = "Microsoft YaHei" if os.name == "nt" else "Noto Sans CJK SC"
SERIF = "Microsoft YaHei" if os.name == "nt" else "Noto Serif CJK SC"
MONO = "Consolas"

CONFIGS = [
    dict(src="README.md", out="00_作品集说明", eyebrow="AI 产品经理作品集 · 00", title="作品集说明",
         subtitle="AI 合同审查工作台", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 个人项目",
         note="一页了解作品、演示路径与讲述提纲。"),
    dict(src="01_需求分析.md", out="01_需求分析", eyebrow="AI 产品经理作品集 · 01", title="需求分析",
         subtitle="AI 合同审查工作台", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 个人项目",
         note="从用户、场景和痛点出发，定义 v1 的问题边界与成功标准。"),
    dict(src="02_方案设计.md", out="02_方案设计", eyebrow="AI 产品经理作品集 · 02", title="方案设计",
         subtitle="AI 合同审查工作台", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 个人项目",
         note="把 AI 能力拆成可编排、可降级、可评测的系统方案。"),
    dict(src="03_PRD.md", out="03_PRD", eyebrow="AI 产品经理作品集 · 03", title="产品需求文档",
         subtitle="AI 合同审查工作台 · PRD", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 个人项目",
         note="面向设计、开发和验收的功能规格与异常处理。"),
    dict(src="04_工作流梳理与优化.md", out="04_工作流梳理与优化", eyebrow="AI 产品经理作品集 · 04", title="工作流梳理与优化",
         subtitle="law_check 历史工作流审计", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 静态走查",
         note="原扣子草稿的静态走查，以及当前本地路线的处理去向。"),
    dict(src="05_合同评审流程指引_功能说明.md", out="05_合同评审流程指引_功能说明", eyebrow="AI 产品经理作品集 · 05", title="合同评审流程指引",
         subtitle="独立指引与工作台第 0 步", meta="第一版展示与受控试用 ｜ 2026 年 11 月 ｜ 脱敏数据",
         note="制度规则来源、两页交互、指引导出与本地参考工具。"),
]


def set_font(run, name, size=None, color=None, bold=None):
    run.font.name = name
    rPr = run._element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts"); rPr.append(rFonts)
    rFonts.set(qn("w:eastAsia"), name)
    rFonts.set(qn("w:ascii"), name)
    rFonts.set(qn("w:hAnsi"), name)
    if size is not None: run.font.size = Pt(size)
    if color is not None: run.font.color.rgb = color
    if bold is not None: run.font.bold = bold


def style_font(style, name, size=None, color=None, bold=None, east=None):
    style.font.name = name
    rPr = style.element.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts"); rPr.append(rFonts)
    for attr in ("w:ascii", "w:hAnsi", "w:eastAsia"):
        rFonts.set(qn(attr), east or name)
    if size is not None: style.font.size = Pt(size)
    if color is not None: style.font.color.rgb = color
    if bold is not None: style.font.bold = bold


def add_bottom_border(paragraph, color=LINE, size=6, space=4):
    pPr = paragraph._p.get_or_add_pPr()
    pBdr = pPr.find(qn("w:pBdr"))
    if pBdr is None:
        pBdr = OxmlElement("w:pBdr"); pPr.append(pBdr)
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single"); bottom.set(qn("w:sz"), str(size))
    bottom.set(qn("w:space"), str(space)); bottom.set(qn("w:color"), color)
    pBdr.append(bottom)


def add_left_border(paragraph, color=BRASS, size=12, space=8):
    pPr = paragraph._p.get_or_add_pPr()
    pBdr = pPr.find(qn("w:pBdr"))
    if pBdr is None:
        pBdr = OxmlElement("w:pBdr"); pPr.append(pBdr)
    left = OxmlElement("w:left")
    left.set(qn("w:val"), "single"); left.set(qn("w:sz"), str(size))
    left.set(qn("w:space"), str(space)); left.set(qn("w:color"), "%02X%02X%02X" % (BRASS[0], BRASS[1], BRASS[2]))
    pBdr.append(left)


def shade_paragraph(paragraph, fill):
    pPr = paragraph._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), fill)
    pPr.append(shd)


def add_field(paragraph, instr):
    run = paragraph.add_run()
    fld_begin = OxmlElement("w:fldChar"); fld_begin.set(qn("w:fldCharType"), "begin")
    instr_el = OxmlElement("w:instrText"); instr_el.set(qn("xml:space"), "preserve"); instr_el.text = instr
    fld_sep = OxmlElement("w:fldChar"); fld_sep.set(qn("w:fldCharType"), "separate")
    txt = OxmlElement("w:t"); txt.text = "1"
    fld_end = OxmlElement("w:fldChar"); fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin); run._r.append(instr_el); run._r.append(fld_sep); run._r.append(txt); run._r.append(fld_end)


def build_reference():
    doc = Document()
    sec = doc.sections[0]
    sec.page_width = Cm(21.0); sec.page_height = Cm(29.7)
    sec.top_margin = Cm(2.1); sec.bottom_margin = Cm(2.1)
    sec.left_margin = Cm(2.35); sec.right_margin = Cm(2.35)
    sec.header_distance = Cm(0.95); sec.footer_distance = Cm(0.95)
    sec.different_first_page_header_footer = True

    normal = doc.styles["Normal"]
    style_font(normal, SANS, 10.5, INK)
    normal.paragraph_format.line_spacing = 1.55
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.space_before = Pt(0)

    for name, size, color, before, after in [
        ("Heading 1", 21, PINE, 0, 18),
        ("Heading 2", 15, PINE, 20, 8),
        ("Heading 3", 12, INK, 14, 5),
    ]:
        st = doc.styles[name]
        style_font(st, SERIF, size, color, True)
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(after)
        st.paragraph_format.keep_with_next = True
        st.paragraph_format.line_spacing = 1.25

    # custom cover styles
    def add_style(name, base="Normal"):
        st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        st.base_style = doc.styles[base]
        return st

    s = add_style("CoverEyebrow")
    style_font(s, SANS, 10, BRASS, False)
    s.paragraph_format.space_before = Pt(170); s.paragraph_format.space_after = Pt(10)

    s = add_style("CoverTitle")
    style_font(s, SERIF, 36, INK, True)
    s.paragraph_format.space_before = Pt(0); s.paragraph_format.space_after = Pt(6)
    s.paragraph_format.line_spacing = 1.12

    s = add_style("CoverSubtitle")
    style_font(s, SERIF, 17, PINE, False)
    s.paragraph_format.space_before = Pt(0); s.paragraph_format.space_after = Pt(30)

    s = add_style("CoverMeta")
    style_font(s, SANS, 10, MUTED, False)
    s.paragraph_format.space_before = Pt(0); s.paragraph_format.space_after = Pt(4)

    s = add_style("CoverNote")
    style_font(s, SANS, 11, INK2, False)
    s.paragraph_format.space_before = Pt(26); s.paragraph_format.space_after = Pt(0)
    s.paragraph_format.line_spacing = 1.8

    # block text (quotes)
    try:
        bt = doc.styles["Block Text"]
    except KeyError:
        bt = add_style("Block Text")
    style_font(bt, SANS, 10, INK2, False)
    bt.paragraph_format.left_indent = Cm(0.55)
    bt.paragraph_format.space_before = Pt(4); bt.paragraph_format.space_after = Pt(8)
    bt.paragraph_format.line_spacing = 1.5

    # source code
    try:
        sc = doc.styles["Source Code"]
    except KeyError:
        sc = add_style("Source Code")
    style_font(sc, MONO, 8.5, INK, False)
    sc.paragraph_format.space_before = Pt(3); sc.paragraph_format.space_after = Pt(3)
    sc.paragraph_format.line_spacing = 1.15

    # inline verbatim char
    try:
        vc = doc.styles["Verbatim Char"]
    except KeyError:
        vc = doc.styles.add_style("Verbatim Char", WD_STYLE_TYPE.CHARACTER)
    style_font(vc, MONO, 9, RGBColor(0x7E, 0x2F, 0x22), False)

    # header / footer
    header = sec.header
    hp = header.paragraphs[0]
    hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    hr = hp.add_run("AI 合同审查工作台 · 产品作品集")
    set_font(hr, SANS, 8.5, MUTED)
    add_bottom_border(hp, LINE, 4, 3)

    footer = sec.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = fp.add_run("第 "); set_font(r, SANS, 8.5, MUTED)
    add_field(fp, "PAGE")
    r = fp.add_run(" 页 / 共 "); set_font(r, SANS, 8.5, MUTED)
    add_field(fp, "NUMPAGES")
    r = fp.add_run(" 页"); set_font(r, SANS, 8.5, MUTED)

    # document properties
    doc.core_properties.title = "AI 合同审查工作台 · 产品作品集"
    doc.core_properties.author = "AI 产品经理候选人"
    doc.core_properties.subject = "AI 产品经理面试作品"

    path = DOCS / "_reference.docx"
    doc.save(path)
    return path


def cover_markdown(cfg):
    return f"""::: {{custom-style="CoverEyebrow"}}
{cfg['eyebrow']}
:::

::: {{custom-style="CoverTitle"}}
{cfg['title']}
:::

::: {{custom-style="CoverSubtitle"}}
{cfg['subtitle']}
:::

::: {{custom-style="CoverMeta"}}
{cfg['meta']}
:::

::: {{custom-style="CoverNote"}}
{cfg['note']}
:::

---

```{{=openxml}}
<w:p><w:r><w:br w:type="page"/></w:r></w:p>
```
"""


USABLE_TWIPS = 9000

def style_tables(doc):
    for table in doc.tables:
        table.alignment = WD_TABLE_ALIGNMENT.CENTER
        table.autofit = False
        tbl = table._tbl
        tblPr = tbl.tblPr
        rows = table.rows
        if not rows:
            continue
        ncols = len(rows[0].cells)
        if ncols == 0:
            continue
        maxlens = []
        for j in range(ncols):
            ml = 4
            for row in rows:
                cells = row.cells
                if j < len(cells):
                    ml = max(ml, len(cells[j].text))
            maxlens.append(min(42, max(8, ml)))
        total = sum(maxlens)
        minimum = min(1100, USABLE_TWIPS // ncols)
        remaining = USABLE_TWIPS - minimum * ncols
        widths = [minimum + int(remaining * w / total) for w in maxlens]
        widths[-1] += USABLE_TWIPS - sum(widths)

        # rebuild tblPr in schema order: style, width, borders, layout, cell margins, look
        style = tblPr.find(qn("w:tblStyle"))
        if style is None:
            style = OxmlElement("w:tblStyle")
        else:
            tblPr.remove(style)
        style.set(qn("w:val"), "TableGrid")
        for child in list(tblPr):
            tblPr.remove(child)
        tblPr.append(style)

        tblW = OxmlElement("w:tblW"); tblW.set(qn("w:type"), "dxa"); tblW.set(qn("w:w"), str(USABLE_TWIPS))
        tblPr.append(tblW)

        borders = OxmlElement("w:tblBorders")
        for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
            el = OxmlElement(f"w:{edge}")
            el.set(qn("w:val"), "single"); el.set(qn("w:sz"), "4")
            el.set(qn("w:space"), "0"); el.set(qn("w:color"), LINE)
            borders.append(el)
        tblPr.append(borders)

        layout = OxmlElement("w:tblLayout"); layout.set(qn("w:type"), "fixed")
        tblPr.append(layout)

        mar = OxmlElement("w:tblCellMar")
        for edge, w in (("top", 40), ("left", 70), ("bottom", 40), ("right", 70)):
            el = OxmlElement(f"w:{edge}")
            el.set(qn("w:w"), str(w)); el.set(qn("w:type"), "dxa")
            mar.append(el)
        tblPr.append(mar)

        look = OxmlElement("w:tblLook")
        look.set(qn("w:val"), "04A0"); look.set(qn("w:firstRow"), "1")
        look.set(qn("w:lastRow"), "0"); look.set(qn("w:firstColumn"), "0")
        look.set(qn("w:lastColumn"), "0"); look.set(qn("w:noHBand"), "0"); look.set(qn("w:noVBand"), "1")
        tblPr.append(look)

        # grid
        grid = tbl.tblGrid
        if grid is not None:
            for gc in list(grid.findall(qn("w:gridCol"))):
                grid.remove(gc)
            for w in widths:
                gc = OxmlElement("w:gridCol"); gc.set(qn("w:w"), str(w)); grid.append(gc)

        for ri, row in enumerate(rows):
            trPr = row._tr.get_or_add_trPr()
            for child in list(trPr):
                trPr.remove(child)
            trPr.append(OxmlElement("w:cantSplit"))
            if ri == 0:
                trPr.append(OxmlElement("w:tblHeader"))
            for j, cell in enumerate(row.cells):
                tcPr = cell._tc.get_or_add_tcPr()
                for child in list(tcPr):
                    tcPr.remove(child)
                tcW = OxmlElement("w:tcW")
                tcW.set(qn("w:type"), "dxa"); tcW.set(qn("w:w"), str(widths[j] if j < len(widths) else widths[-1]))
                tcPr.append(tcW)
                shd = OxmlElement("w:shd")
                shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto")
                shd.set(qn("w:fill"), PINE_HEX if ri == 0 else ("FAF7EF" if ri % 2 == 0 else "FFFFFF"))
                tcPr.append(shd)
                vAlign = OxmlElement("w:vAlign"); vAlign.set(qn("w:val"), "center")
                tcPr.append(vAlign)
                for p in cell.paragraphs:
                    # undefined "Compact" style breaks LibreOffice table import
                    p.style = doc.styles["Normal"]
                    p.paragraph_format.space_before = Pt(2)
                    p.paragraph_format.space_after = Pt(2)
                    p.paragraph_format.line_spacing = 1.2
                    for run in p.runs:
                        set_font(run, SANS, 8.8, WHITE if ri == 0 else INK, True if ri == 0 else None)

def style_paragraphs(doc):
    for p in doc.paragraphs:
        name = p.style.name if p.style is not None else ""
        if p._p.findall(".//" + qn("w:drawing")):
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.keep_together = True
        if name in ("Block Text", "Quote"):
            add_left_border(p, BRASS, 14, 8)
            for run in p.runs:
                set_font(run, SANS, 10, INK2)
        elif name == "Source Code":
            shade_paragraph(p, SOFT_HEX)
            for run in p.runs:
                set_font(run, MONO, 8.4, INK)
        elif name == "Heading 1":
            add_bottom_border(p, LINE, 6, 6)
            for run in p.runs:
                set_font(run, SERIF, 21, PINE, True)
        elif name == "Heading 2":
            for run in p.runs:
                set_font(run, SERIF, 15, PINE, True)
        elif name == "Heading 3":
            for run in p.runs:
                set_font(run, SERIF, 12, INK, True)


def build_one(cfg, ref_path):
    src = ROOT / cfg["src"]
    md = src.read_text(encoding="utf-8")
    lines = md.splitlines()
    if lines and lines[0].startswith("# "):
        lines = lines[1:]
    body = "\n".join(lines).lstrip("\n")
    # Keep repository references readable when Word/PDF is opened separately.
    body = re.sub(r"(?<!!)\[([^\]\n]+)\]\((?!https?://|mailto:|#)[^)\n]+\)", r"\1", body)
    tmp_md = TMP / f"_{cfg['out']}.md"
    tmp_md.write_text(cover_markdown(cfg) + "\n" + body, encoding="utf-8")

    out_docx = DOCS / f"{cfg['out']}.docx"
    cmd = [
        "pandoc", str(tmp_md), "-f", "markdown+pipe_tables+raw_attribute+fenced_divs",
        "-t", "docx", "--reference-doc", str(ref_path),
        "--resource-path", os.pathsep.join([str(ROOT), str(ASSETS)]),
        "--columns=110", "-o", str(out_docx)
    ]
    subprocess.run(cmd, check=True, cwd=ROOT)

    doc = Document(out_docx)
    style_tables(doc)
    style_paragraphs(doc)
    doc.save(out_docx)

    tmp_md.unlink(missing_ok=True)
    if os.name == "nt":
        return out_docx

    # PDF
    env = os.environ.copy()
    if os.name != "nt":
        env.setdefault("HOME", str(TMP))
    profile = TMP / "lo_profile"
    profile.mkdir(exist_ok=True)
    pdf_cmd = [
        "soffice", "--headless", "-env:UserInstallation=" + profile.as_uri(),
        "--convert-to", "pdf", "--outdir", str(TMP), str(out_docx)
    ]
    subprocess.run(pdf_cmd, check=True, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    shutil.copy(TMP / f"{cfg['out']}.pdf", DOCS / f"{cfg['out']}.pdf")
    tmp_md.unlink(missing_ok=True)
    return out_docx


def export_with_word():
    script = "\n$ErrorActionPreference = 'Stop'\n$ProgressPreference = 'SilentlyContinue'\n$app = New-Object -ComObject Word.Application\n$app.Visible = $false\n$app.DisplayAlerts = 0\n$app.AutomationSecurity = 3\ntry {\n    foreach ($path in (Get-ChildItem -LiteralPath $env:PORTFOLIO_DOCS_DIR -File -Filter '0*.docx')) {\n        $doc = $app.Documents.Open($path.FullName, $false, $true)\n        try {\n            $out = [IO.Path]::ChangeExtension($path.FullName, '.pdf')\n            $doc.ExportAsFixedFormat($out, 17)\n        } finally { $doc.Close() }\n    }\n} finally { $app.Quit() }\n"
    encoded = b64encode(script.encode("utf-16le")).decode("ascii")
    env = dict(os.environ, PORTFOLIO_DOCS_DIR=str(DOCS))
    subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive",
                    "-EncodedCommand", encoded], env=env, check=True)


def main():
    DOCS.mkdir(exist_ok=True)
    ref = build_reference()
    for cfg in CONFIGS:
        print("building", cfg["out"])
        build_one(cfg, ref)
    if os.name == "nt":
        export_with_word()
    ref.unlink()
    print("done")


if __name__ == "__main__":
    main()
