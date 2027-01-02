from pathlib import Path
import platform,json,zipfile,xml.etree.ElementTree as ET
assert platform.node().upper()=='SERVER-OAH'
import pymupdf as fitz
from PIL import Image
work=Path('../../../../')
n=int((work/'velocity-word-count.txt').read_text())
pdf=fitz.open('VELOCITY.pdf')
assert pdf.metadata['author']=='Mohamed Gad, MSDS'
for kind in ['word','pdf']:
 count=n if kind=='word' else len(pdf)
 im=Image.new('RGB',(4*252,328*((count+3)//4)),'#dfe4e7')
 for i in range(count):
  if kind=='word':
   page=Image.open(work/f'velocity-word-{i}.png').convert('RGBA')
   white=Image.new('RGBA',page.size,'white');white.alpha_composite(page);page=white.convert('RGB')
  else:
   pix=pdf[i].get_pixmap();page=Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
   for b in pdf[i].get_text('blocks'):assert b[0]>15 and b[2]<596 and b[3]<790,b
  page.thumbnail((248,324));im.paste(page,(252*(i%4),328*(i//4)))
 im.save(work/f'velocity-{kind}.png')
with zipfile.ZipFile('VELOCITY.docx') as z:
 xml=ET.fromstring(z.read('word/document.xml'))
 doc=' '.join(e.text or '' for e in xml.iter() if e.tag.endswith('}t'))
 assert len([e for e in xml.iter() if e.tag.endswith('}drawing')])==10
 assert 'Mohamed Gad, MSDS' in z.read('docProps/core.xml').decode()
 assert 'implementation and execution. References' in doc
 for line in Path('VELOCITY.md').read_text('utf8').splitlines():
  if line and not line.startswith('!'):assert line.strip('# ') in doc
tex=Path('VELOCITY.tex').read_text('utf8')
assert tex.count('includegraphics')==10 and tex.count('{')==tex.count('}') and 'implementation and execution.\n\n\\section*{References}' in tex
print('Checked layouts and authorship. Word pages',n,'PDF',len(pdf))
