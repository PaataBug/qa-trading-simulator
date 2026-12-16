"""Run from the repository root with Python, reportlab and pypdf."""
import hashlib,json,os
os.environ['SOURCE_DATE_EPOCH']='1797445740'  # Original review timestamp
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
from pypdf import PdfReader
def read(name):return json.loads(Path(name).read_bytes())
d=read('src/release.json')
copy=read('src/review-copy.json')
history=read('src/history.json')
a,b,c,e=d['rows']
assert [r['mode'] for r in d['rows']]==['hidden']*2+['corrected']*2
for row in d['rows']:
 hidden=row['mode']=='hidden'
 assert row['observed']<3000<=row['abort']<row['retry']
 assert row['net']==row['filled']==100 and row['open']==100*hidden
 assert len(set(row['ids']))==1+hidden and row['http']==(201 if hidden else 200)
assert history['runs'][3]['checks'][7]['facts']['cancelled']==60
path=Path('docs/Release-decision.pdf')
w,h=A4
pdf=Canvas(str(path),pagesize=A4,invariant=0,pageCompression=1)
pdf.setTitle('Would I ship it? | A17 release decision')
pdf.setAuthor('Paata Bugianishvili')
pdf.setCreator('QA Portfolio')
pdf.setSubject('Lost order confirmation in a fictional trading simulator')
ink='#171B21'; blue='#203FB6'; grey='#46525C'; red='#8C3617'
reg='Helvetica'; bold='Helvetica-Bold'; serif='Times-Roman'
def text(x,y,t,size=11,font=reg,col=ink,right=False):
 t=str(t)
 pdf.setFont(font,size);pdf.setFillColor(col)
 n=pdf.stringWidth(t,font,size)
 assert (x-n>=34 if right else x+n<=w-34),(t,x+n)
 (pdf.drawRightString if right else pdf.drawString)(x,h-y,t)
def rule(y,col='#CACBC5',start=42,end=w-42,wt=.65):
 pdf.setStrokeColor(col);pdf.setLineWidth(wt);pdf.line(start,h-y,end,h-y)
def para(x,y,t,width=507,size=11,leading=15,font=reg,col=grey):
 for line in simpleSplit(t,font,size,width):
  text(x,y,line,size,font,col)
  y+=leading
 return y
def head(i,label):
 rule(35,ink,wt=1.5)
 text(42,54,'QA   /   '+label.upper(),9,bold,blue)
 text(w-42,54,'16 DEC 2026    /    SIMULATION',9,bold,grey,True)
 rule(787,ink)
 text(42,806,'Paata Bugianishvili    /    Senior QA Engineer & QA Lead',9,bold)
 text(w-42,806,'A17      /      0'+str(i)+'  OF  02',9,bold,blue,True)
def title(y,label):text(42,y,label,21,serif)
head(1,'Release decision')
text(42,108,d['title'],42,serif)
assert para(42,140,d['memo'],501,15.5,20,serif,ink)<212
text(42,223,'ONE MARKET BUY    /    100 SIM-A    /    REFERENCE A17',9,bold,blue)
rule(236,ink)
for i,values in enumerate([
 ('Final clone · repetition 1','Hidden duplicate','Corrected retry'),
 ('My recommendation','Hold','Clear this path'),
 ('Retry response','201 · new O-302','200 · same O-301'),
 ('Distinct orders',len(a['ids']),len(c['ids'])),
 ('Filled / net position','100 / +100','100 / +100'),
 ('Still open',str(a['open'])+' units',str(c['open'])+' units')]):
 y=257+i*30
 if i==5:
  pdf.setFillColor('#F0F0E9');pdf.rect(42,h-y-9,w-84,29,fill=1,stroke=0)
 for k,(x,v) in enumerate(zip([49,371,544],values)):
  text(x,y,v,10.5 if not i else 11,bold if i in [0,1,5] else reg,(red if k==1 else blue) if k and i in [1,5] else ink,k>0)
 rule(y+10)
title(455,'What changed my decision')
assert para(42,478,'The first buy filled before the browser gave up waiting. A second order could still execute in the faulty version. The fix returned the original order for unchanged terms. I checked the accepted IDs, fills and remaining quantity in both repetitions.')<546
title(557,'What would make me stop')
assert para(42,580,'I’d stop for another accepted order on the same instruction, an unexplained quantity or any cross-account exposure. A missing timestamp leaves the timing claim unresolved. If I can already prove a duplicate, I keep the hold.')<642
rule(642,blue)
text(42,665,'NEXT TEST    /    SERVICE RESTART    /    UNTESTED',9,bold,blue)
assert para(42,691,d['defer'],504,13.5,17,serif,ink)<755
text(42,765,'Scope    /    One service, synthetic accounts and controlled fills. No live deployment.',10,reg,grey)
pdf.showPage()
head(2,'Engineering evidence')
text(42,99,'Follow the lost confirmation',31,serif)
text(42,124,'Chromium   /   '+d['commit'][:7]+'   /   Elapsed milliseconds from the first submission in each run',10,reg,grey)
for i,r in enumerate([a,b,c,e]):
 y=189+i*24
 for x,t in zip([42,222,301,379,462,552],[r['run']+'  ·  '+str(r['rep']),format(r['observed'],'.1f'),format(r['abort'],'.1f'),format(r['retry'],'.1f'),r['http'],str(len(r['ids']))+' / '+str(r['open'])]):
  text(x,y,t,10,reg,ink,x!=42)
 rule(y+7)
for x,t in zip([42,222,301,379,462,552],['Run · rep','SQL seen','Abort','Retry','HTTP','Orders / open']):text(x,164,t,9,bold,blue,x!=42)
rule(172,ink)
assert para(42,291,'SQL had already seen the order before the 3000 ms deadline and the browser abort in each run. The read bounds commit time. It cannot identify the exact instant of commit.',size=10.5)<333
title(352,'How I prioritized regression')
for i,(label,body) in enumerate([
('Order integrity','Both hidden retries failed line 27. I expected one accepted order and found two. Both corrected retries passed.'),
('Account boundaries','Three pairs shared A17 across different accounts. Each cross-account inspection returned 401.'),
('Cancellation','After a staged 40-unit fill, the API cancelled 60. Open fell to zero. Repeating cancellation left the ledger unchanged.'),
('Recovery','All 15 live simulator checks passed across three engines. Reload used one submission and a lookup.'),
('Evidence gap','The earlier e66b65cc run lacked one timely read. I kept that attempt inconclusive and excluded demos from routine totals.')]):
 y=382+i*45
 text(42,y,label,10.5,bold)
 assert para(178,y,body,374,10.1,13)<y+44
 rule(y+27)
title(622,'If the problem returns')
assert para(42,645,'I’d preserve order IDs and alert the release owner. Pause the affected action and reconcile orders, fills and exposure. A rollback cannot undo accepted orders. Resume only after the affected check passes and every quantity is accounted for.',size=10.5,leading=14)<704
text(42,715,'EVIDENCE INDEX',9,bold,blue)
text(42,733,'Final clone    /    automation/tests/order-retry.spec.ts · line 27    /    core '+d['core'],9.5,reg,grey)
text(42,749,d['commit'],9,'Courier',grey)
text(42,765,'Separate coverage    /    e814673 · fbaee078-632    /    Timing gap    /    ad39496 · e66b65cc-5d1 · rep 1',9.3,reg,grey)
pdf.showPage();pdf.save()
reader=PdfReader(path)
assert len(reader.pages)==2
for page in reader.pages:assert not page.get('/Annots')
pdftext=' '.join(' '.join(page.extract_text().split()) for page in reader.pages)
for v in [d['memo'],d['defer'],d['commit'],*[str(r[k]) for r in d['rows'] for k in ['run','observed','abort','retry']]]:
 assert v in pdftext,v
files=['src/release.json','src/review-copy.json','src/history.json','docs/Release-decision.pdf','scripts/memo.py']
def digest(f):return hashlib.sha256(Path(f).read_bytes().replace(b'\r\n',b'\n') if not f.endswith('.pdf') else Path(f).read_bytes()).hexdigest()
Path('docs/memo-inputs.json').write_text(json.dumps({f:digest(f) for f in files},indent=2)+'\n',encoding='utf8')
print(reader.metadata)
