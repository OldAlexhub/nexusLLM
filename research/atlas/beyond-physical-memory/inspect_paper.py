import platform
if platform.node().upper()!='SERVER-OAH':raise SystemExit('host')
import pymupdf as fitz
from pathlib import Path
from PIL import Image
from zipfile import ZipFile
from xml.etree import ElementTree as ET
pdf=fitz.open('ATLAS.pdf');im=Image.new('RGB',(310*3,405*3),'#cccccc')
for i,p in enumerate(pdf):
 pix=p.get_pixmap(matrix=fitz.Matrix(.5,.5));im.paste(Image.frombytes('RGB',(pix.width,pix.height),pix.samples),(310*(i%3),405*(i//3)))
 for block in p.get_text('blocks'):
  assert block[0]>15 and block[2]<598 and block[3]<788,block
im.save('../../../../review.png')
with ZipFile('ATLAS.docx') as z:
 xml=ET.fromstring(z.read('word/document.xml'))
 text=' '.join(n.text or '' for n in xml.iter() if n.tag.endswith('}t'))
 assert len([n for n in xml.iter() if n.tag.endswith('}drawing')])==2
 assert 'Mohamed Gad, MSDS' in text and 'implementation and execution. References' in text
 assert 'Mohamed Gad, MSDS' in z.read('docProps/core.xml').decode()
 for line in Path('ATLAS.md').read_text('utf8').splitlines():
  if line and not line.startswith('!'):assert line.strip('# ') in text
 print('PDF bounds and Word content, images, metadata, disclosure verified')

