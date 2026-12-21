#!/usr/bin/env python3
"""重跑驗證：python3 scripts/validate.py（在交付根目錄）"""
import csv,json,sys,pathlib
root=pathlib.Path(__file__).resolve().parent.parent
errs=[]
def rows(f):
 p=root/f
 if not p.exists(): errs.append(f'missing {f}'); return []
 return list(csv.DictReader(open(p,encoding='utf-8')))
prod=rows('products.csv'); src={r['source_id'] for r in rows('sources.csv')}
for r in prod:
 if r['source_id'] not in src: errs.append(f"orphan product {r['product_id']}")
 if r['status']=='verified' and not (r['kcal_kg'] or r['kcal_unit']): errs.append(f"verified without kcal {r['product_id']}")
 # 第二遍換算驗算
 if r['energy_value'] and r['energy_unit']=='kcal/100g' and r['kcal_kg']:
  if abs(float(r['energy_value'])*10-float(r['kcal_kg']))>1e-6: errs.append(f"kcal conv {r['product_id']}")
ids=[r['product_id'] for r in prod]
if len(ids)!=len(set(ids)): errs.append('duplicate product_id')
for f in ['evidence.csv','alternatives.csv','line_qa.csv','guides.csv','issues.csv','run_log.csv']:
 rows(f)
inp=[json.loads(l) for l in open(root/'blind/inputs.jsonl',encoding='utf-8') if l.strip()]
if len(inp)!=36: errs.append(f'blind inputs {len(inp)}!=36')
if any(set(x)!={'id','text'} for x in inp): errs.append('blind input fields')
lk=json.load(open(root/'lookup.json',encoding='utf-8'))
if any(x['allowed_for_demo'] and x['status']!='verified' for x in lk): errs.append('demo allowed non-verified')
print(f"products={len(prod)} verified={sum(r['status']=='verified' for r in prod)} blind={len(inp)} errors={errs}")
sys.exit(1 if errs else 0)
