import os
from docx import Document
from docx.oxml.ns import qn
from docx.table import Table
from docx.text.paragraph import Paragraph

SRC = r"C:\Abir\Akij Resources\Strategic planning Department\Documents\15122026 Marketing Activity Tracker in Calender\All jds"
OUT = os.path.join(SRC, "_extracted2")
os.makedirs(OUT, exist_ok=True)

def iter_blocks(doc):
    for child in doc.element.body.iterchildren():
        if child.tag == qn('w:p'):
            yield Paragraph(child, doc)
        elif child.tag == qn('w:tbl'):
            yield Table(child, doc)

def extract(path):
    doc = Document(path)
    lines = []
    for b in iter_blocks(doc):
        if b.__class__.__name__ == 'Paragraph':
            t = b.text.strip()
            if t: lines.append(t)
        else:
            lines.append("=== TABLE ===")
            for row in b.rows:
                cells = [c.text.strip().replace('\n', ' / ') for c in row.cells]
                seen = []
                for c in cells:
                    if not seen or seen[-1] != c:
                        seen.append(c)
                lines.append(" | ".join(seen))
            lines.append("=== END TABLE ===")
    return "\n".join(lines)

for fn in sorted(os.listdir(SRC)):
    if fn.lower().endswith('.docx'):
        try:
            txt = extract(os.path.join(SRC, fn))
            out = os.path.join(OUT, os.path.splitext(fn)[0] + '.txt')
            with open(out, 'w', encoding='utf-8') as f:
                f.write(txt)
            print(f"OK  {fn}  -> {len(txt)} chars")
        except Exception as e:
            print(f"ERR {fn}: {e}")
print("DONE")
