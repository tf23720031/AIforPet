# 一次性遷移（已執行，勿重跑）：三個開卷集 schema 1 → 2。執行後另將 events[].eaten 改名為 qty。
# 逐題覆寫表 OVR 為人工審閱後的攝取軸判定；R02、H20 改為「可能重複」（P0-4）。
import json,re,sys
EAT=re.compile(r'吃了|吃掉|吃完|吃光|只吃|吃剩|剩下|剩了|剩\d|剩10|一半|各吃|吃乾糧|吃星星|吃過|吃飯|吃下')
# 每題每筆事件的攝取軸（依事件順序）；未列者依該寵物相關訊息是否明示吃下判斷
OVR={
 'R18':['estimated','confirmed'], 'R21':['estimated','confirmed'], 'R03':['estimated',None], 'R20':['estimated'],
 'R05':['estimated','estimated'], 'R17':['estimated','estimated'], 'R19':['estimated','estimated'], 'R24':['estimated','estimated'],
 'R27':['estimated','estimated'], 'H04':['estimated','estimated'], 'K04':['estimated','estimated'], 'K14':['estimated','estimated'],
 'H10':['estimated',None], 'H11':['estimated'], 'K03':['estimated'], 'K15':['estimated'], 'R04':['estimated'], 'K09':[None],
 'H03':['estimated'], 'H16':['estimated'], 'K01':['estimated'], 'H01':['confirmed'], 'H19':['confirmed'], 'K10':['confirmed'],
 'K06':['estimated'], 'K12':['estimated'], 'H14':['estimated'], 'R31':['estimated'], 'R23':['estimated'], 'K16':['confirmed'],
 'R13':[], 'H12':[], 'R16':['estimated'], 'H18':['estimated'], 'R01':['estimated'], 'R28':['estimated'], 'R08':['estimated'],
 'R06':['estimated'], 'R07':['estimated'], 'H05':['estimated'], 'H06':['confirmed'], 'R02':['estimated',None], 'H20':['estimated',None],
}
RESEND={'R02','H20'}
def migrate(path):
    d=json.load(open(path)); rows=[]
    for sc in d['scenarios']:
        e=sc['expected']; text=' '.join(m.get('text','') for m in sc['messages'])
        ov=OVR.get(sc['id'])
        if sc['id'] in RESEND:
            e['events'].append({'pet':sc['pets'][0],'item':e['events'][0]['item'],'status':'pending'})
            for m in sc['messages'][1:2]: e['actions'][m['id']]=['possible_duplicate']
            if 'possible_duplicate' not in e['openQuestions']: e['openQuestions'].append('possible_duplicate')
        est={}
        for i,ev in enumerate(e['events']):
            old=ev['status']
            if old in ('pending','conflict'): continue
            if old=='quantity_unknown':
                ev['status']='confirmed'; ev['intake']='unknown'; ev.pop('eaten',None); ev.pop('kcal',None); continue
            intake = ov[i] if ov and i < len(ov) and ov[i] else ('confirmed' if EAT.search(text) else 'estimated')
            ev['intake']=intake
            if intake=='estimated' and ev.get('kcal') is not None: est[ev['pet']]=est.get(ev['pet'],0)+ev['kcal']
        conf={p:0 for p in sc['pets']}
        for ev in e['events']:
            if ev['status']=='confirmed' and ev.get('intake')=='confirmed' and ev.get('kcal') is not None: conf[ev['pet']]=round(conf.get(ev['pet'],0)+ev['kcal'],2)
        e['confirmedKcal']=conf; e['estimatedKcal']={p:round(est.get(p,0),2) for p in sc['pets']}
        if any(ev['status']=='confirmed' and ev.get('intake')=='estimated' for ev in e['events']) and 'intake_check' not in e['openQuestions']: e['openQuestions'].append('intake_check')
        rows.append((sc['id'],sc['title'][:18],[(ev['pet'],ev['status'],ev.get('intake'),ev.get('kcal')) for ev in e['events']],e['confirmedKcal'],e['estimatedKcal'],e['openQuestions']))
    d['schema']=2
    d['level']=d['level'].split('；')[0]+'；schema 2 遷移（0.4 狀態分軸，2026-12-21，已開卷）'
    d['migration_note']='0.4 起投放／餵食量只算估計攝取；同一人同量相近時間不再直接判重複（R02、H20 改為可能重複）。遷移規則見 commit 訊息。'
    json.dump(d,open(path,'w'),ensure_ascii=False,indent=1)
    return rows
for f in sys.argv[1:]:
    for r in migrate(f): print(*r)
