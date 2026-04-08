import json

data = json.load(open('../kien-research/experiments/phgt_shhs/results_peredge_v2_t1/attention_analysis/per_patient_attention.json'))

cvd_pos = sorted([p for p in data if p['true_label']==1 and p['pred_label']==1], key=lambda x: -x['prob_cvd'])[:5]
cvd_neg = sorted([p for p in data if p['true_label']==0 and p['pred_label']==0], key=lambda x: x['prob_cvd'])[:5]
fp = sorted([p for p in data if p['true_label']==0 and p['pred_label']==1], key=lambda x: -x['prob_cvd'])[:3]
fn = sorted([p for p in data if p['true_label']==1 and p['pred_label']==0], key=lambda x: x['prob_cvd'])[:3]
special = [p for p in data if p['patient_idx'] in [1119, 1244]]

all_s = cvd_pos + cvd_neg + fp + fn + special
seen = set()
unique = []
for p in all_s:
    if p['patient_idx'] not in seen:
        seen.add(p['patient_idx'])
        unique.append(p)

# Also compute population stats for z-scores
import statistics
token_stats = {}
tokens = list(data[0]['attention_scores'].keys())
for t in tokens:
    vals = [p['attention_scores'][t] for p in data]
    token_stats[t] = {'mean': statistics.mean(vals), 'std': statistics.stdev(vals)}

output = {'patients': unique, 'population_stats': token_stats}
with open('src/patientData.json', 'w') as f:
    json.dump(output, f, indent=2)

print(f"Exported {len(unique)} patients")
for p in unique:
    label = 'TP' if p['true_label']==1 and p['pred_label']==1 else 'TN' if p['true_label']==0 and p['pred_label']==0 else 'FP' if p['true_label']==0 and p['pred_label']==1 else 'FN'
    print(f"  Patient {p['patient_idx']}: prob={p['prob_cvd']:.3f} [{label}]")
