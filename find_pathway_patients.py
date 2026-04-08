import json
import pandas as pd
import numpy as np

# Load data
df = pd.read_csv('../kien-research/experiments/phgt_shhs/causal_input_30vars.csv')
attn_data = json.load(open('../kien-research/experiments/phgt_shhs/results_peredge_v2_t1/attention_analysis/per_patient_attention.json'))
pop_stats = json.load(open('src/patientData.json'))['population_stats']

# Build patient_idx -> attention map
attn_map = {p['patient_idx']: p for p in attn_data}

# Get all patient indices that are in attention data
attn_indices = set(p['patient_idx'] for p in attn_data)

print(f"Total patients in CSV: {len(df)}")
print(f"Total patients with attention: {len(attn_data)}")
print(f"CSV columns: {list(df.columns)}")
print()

# Check available columns
for col in ['age_s1', 'gender', 'bmi_s1', 'systbp', 'diasbp', 'avgsat',
            'ohga1', 'insuln1', 'hdl', 'lvh3_1', 'htnmed1', 'hf15',
            'warf1', 'benzod1', 'sleepy02', 'naps02', 'sa15',
            'smokstat_s1', 'alcoh', 'educat', 'race', 'outcome_any_cvd',
            'asa15', 'ccb1', 'ace1']:
    if col in df.columns:
        print(f"  {col}: mean={df[col].mean():.3f}, min={df[col].min()}, max={df[col].max()}")

print()

# Define multi-step pathways (3+ variables in chain)
# Each pathway: list of (variable, condition_description, check_function)

def zscore(patient_idx, token):
    if patient_idx not in attn_map:
        return 0
    val = attn_map[patient_idx]['attention_scores'].get(token, 0)
    s = pop_stats.get(token, {'mean': 0, 'std': 1})
    if s['std'] == 0:
        return 0
    return (val - s['mean']) / s['std']

def attn_val(patient_idx, token):
    if patient_idx not in attn_map:
        return 0
    return attn_map[patient_idx]['attention_scores'].get(token, 0)

# P1: Age(high) → systbp(high) → CVD
# P3: benzod1(=1) → sleepy02(high) → bmi_s1(high) → [ohga1(=1)] → CVD
# P4: sa15(high) → hf15(=1) → [warf1(=1)] → CVD
# P6: naps02(high) → ohga1(=1) → systbp(high) → CVD
# P8: hf15(=1) → warf1(=1) → CVD + asa15

# Compute medians for thresholds
age_med = df['age_s1'].median()
systbp_med = df['systbp'].median()
diasbp_med = df['diasbp'].median()
bmi_med = df['bmi_s1'].median()
sleepy_med = df['sleepy02'].median()
naps_med = df['naps02'].median()
sa15_med = df['sa15'].median() if 'sa15' in df.columns else 0
avgsat_med = df['avgsat'].median()

print(f"Medians: age={age_med}, systbp={systbp_med}, bmi={bmi_med}, sleepy={sleepy_med}, naps={naps_med}, avgsat={avgsat_med}")
print()

results = {}

# ============ P1: Age → Hypertension → CVD ============
# Chain: age_s1(high) → systbp(high) → CVD=1
print("=" * 60)
print("P1: Age → Hypertension → CVD (3 vars)")
print("=" * 60)
p1_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    if (row['age_s1'] > age_med + 10 and  # clearly older
        row['systbp'] > systbp_med + 10 and  # clearly hypertensive
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):  # correct prediction

        z_systbp = zscore(idx, 'sem:systbp__outcome_any_cvd')
        z_age = zscore(idx, 'sem:age_s1__outcome_any_cvd')
        score = z_systbp + z_age  # combined pathway signal
        p1_patients.append({
            'idx': idx, 'age': row['age_s1'], 'systbp': row['systbp'],
            'diasbp': row['diasbp'], 'prob': p['prob_cvd'],
            'z_systbp': z_systbp, 'z_age': z_age, 'score': score,
            'htnmed': row.get('htnmed1', 0), 'bmi': row['bmi_s1']
        })

p1_patients.sort(key=lambda x: -x['score'])
for p in p1_patients[:5]:
    print(f"  Patient {p['idx']}: age={p['age']:.0f}, systbp={p['systbp']:.0f}, diasbp={p['diasbp']:.0f}, "
          f"htnmed={p['htnmed']}, prob={p['prob']:.3f}, z_systbp={p['z_systbp']:+.2f}, z_age={p['z_age']:+.2f}")
results['P1'] = p1_patients[:5]

# ============ P3: Sleep → Metabolic → CVD (NOVEL) ============
# Chain: benzod1(=1) → sleepy02(high) → bmi_s1(high) → ohga1(=1) → CVD
print()
print("=" * 60)
print("P3: Benzod → Sleepiness → BMI → Diabetes → CVD (4-5 vars, NOVEL)")
print("=" * 60)
p3_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    # Full chain: benzod → sleepy → bmi → ohga1 → CVD
    if (row.get('benzod1', 0) == 1 and
        row['sleepy02'] > sleepy_med and
        row['bmi_s1'] > 28 and  # overweight/obese
        row.get('ohga1', 0) == 1 and
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):

        z_ohga = zscore(idx, 'sem:ohga1__outcome_any_cvd')
        p3_patients.append({
            'idx': idx, 'benzod': 1, 'sleepy': row['sleepy02'],
            'bmi': row['bmi_s1'], 'ohga': 1,
            'prob': p['prob_cvd'], 'z_ohga': z_ohga,
            'age': row['age_s1'], 'gender': row['gender']
        })

p3_patients.sort(key=lambda x: -x['z_ohga'])
print(f"  Found {len(p3_patients)} patients with full P3 chain")
for p in p3_patients[:5]:
    print(f"  Patient {p['idx']}: benzod=1, sleepy={p['sleepy']:.1f}, bmi={p['bmi']:.1f}, "
          f"ohga=1, age={p['age']:.0f}, prob={p['prob']:.3f}, z_ohga={p['z_ohga']:+.2f}")

# Relaxed: without benzod requirement (sleepy → bmi → ohga → CVD)
if len(p3_patients) < 3:
    print("\n  Relaxed (no benzod1 requirement):")
    p3b_patients = []
    for idx, row in df.iterrows():
        if idx not in attn_indices:
            continue
        p = attn_map[idx]
        if (row['sleepy02'] > sleepy_med + 2 and
            row['bmi_s1'] > 30 and
            row.get('ohga1', 0) == 1 and
            row['outcome_any_cvd'] == 1 and
            p['pred_label'] == 1):

            z_ohga = zscore(idx, 'sem:ohga1__outcome_any_cvd')
            p3b_patients.append({
                'idx': idx, 'benzod': row.get('benzod1', 0),
                'sleepy': row['sleepy02'], 'bmi': row['bmi_s1'], 'ohga': 1,
                'prob': p['prob_cvd'], 'z_ohga': z_ohga,
                'age': row['age_s1'], 'naps': row.get('naps02', 0)
            })
    p3b_patients.sort(key=lambda x: -x['z_ohga'])
    for p in p3b_patients[:5]:
        print(f"  Patient {p['idx']}: sleepy={p['sleepy']:.1f}, bmi={p['bmi']:.1f}, "
              f"ohga=1, naps={p['naps']:.1f}, prob={p['prob']:.3f}, z_ohga={p['z_ohga']:+.2f}")
    if p3b_patients:
        results['P3'] = p3b_patients[:5]

if p3_patients:
    results['P3'] = p3_patients[:5]

# ============ P4: OSA → Heart Failure → CVD (NOVEL) ============
# Chain: sa15(high) → hf15(=1) → CVD
print()
print("=" * 60)
print("P4: Sleep Apnea → Heart Failure → CVD (NOVEL)")
print("=" * 60)
p4_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    if ('sa15' in df.columns and row['sa15'] > sa15_med and
        row.get('hf15', 0) == 1 and
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):

        z_hf = zscore(idx, 'sem:hf15__outcome_any_cvd')
        p4_patients.append({
            'idx': idx, 'sa15': row['sa15'], 'hf15': 1,
            'warf': row.get('warf1', 0),
            'prob': p['prob_cvd'], 'z_hf': z_hf,
            'age': row['age_s1'], 'bmi': row['bmi_s1']
        })

p4_patients.sort(key=lambda x: -x['z_hf'])
print(f"  Found {len(p4_patients)} patients")
for p in p4_patients[:5]:
    print(f"  Patient {p['idx']}: sa15={p['sa15']:.1f}, hf15=1, warf={p['warf']}, "
          f"age={p['age']:.0f}, bmi={p['bmi']:.1f}, prob={p['prob']:.3f}, z_hf={p['z_hf']:+.2f}")
results['P4'] = p4_patients[:5]

# ============ P6 extended: Napping → Diabetes → BP → CVD ============
print()
print("=" * 60)
print("P6: Napping → Diabetes → Hypertension → CVD (4 vars)")
print("=" * 60)
p6_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    if (row['naps02'] > naps_med + 1 and  # excessive napping
        row.get('ohga1', 0) == 1 and
        row['systbp'] > systbp_med and
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):

        z_ohga = zscore(idx, 'sem:ohga1__outcome_any_cvd')
        z_systbp = zscore(idx, 'sem:systbp__outcome_any_cvd')
        p6_patients.append({
            'idx': idx, 'naps': row['naps02'], 'ohga': 1,
            'systbp': row['systbp'], 'prob': p['prob_cvd'],
            'z_ohga': z_ohga, 'z_systbp': z_systbp,
            'age': row['age_s1'], 'bmi': row['bmi_s1'],
            'score': z_ohga + z_systbp
        })

p6_patients.sort(key=lambda x: -x['score'])
print(f"  Found {len(p6_patients)} patients")
for p in p6_patients[:5]:
    print(f"  Patient {p['idx']}: naps={p['naps']:.1f}, ohga=1, systbp={p['systbp']:.0f}, "
          f"age={p['age']:.0f}, bmi={p['bmi']:.1f}, prob={p['prob']:.3f}, "
          f"z_ohga={p['z_ohga']:+.2f}, z_systbp={p['z_systbp']:+.2f}")
results['P6'] = p6_patients[:5]

# ============ P8: HF → Warfarin → CVD ============
print()
print("=" * 60)
print("P8: Heart Failure → Warfarin → Aspirin → CVD (3-4 vars)")
print("=" * 60)
p8_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    if (row.get('hf15', 0) == 1 and
        row.get('warf1', 0) == 1 and
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):

        z_hf = zscore(idx, 'sem:hf15__outcome_any_cvd')
        z_htnmed = zscore(idx, 'sem:htnmed1__outcome_any_cvd')
        p8_patients.append({
            'idx': idx, 'hf15': 1, 'warf1': 1,
            'asa15': row.get('asa15', 0), 'htnmed': row.get('htnmed1', 0),
            'prob': p['prob_cvd'], 'z_hf': z_hf,
            'age': row['age_s1'], 'bmi': row['bmi_s1']
        })

p8_patients.sort(key=lambda x: -x['z_hf'])
print(f"  Found {len(p8_patients)} patients")
for p in p8_patients[:5]:
    print(f"  Patient {p['idx']}: hf15=1, warf1=1, asa15={p['asa15']}, htnmed={p['htnmed']}, "
          f"age={p['age']:.0f}, prob={p['prob']:.3f}, z_hf={p['z_hf']:+.2f}")
results['P8'] = p8_patients[:5]

# ============ P2: Obesity → Desaturation pathway ============
# age/gender → bmi(high) → avgsat(low) + systbp(high)
print()
print("=" * 60)
print("P2: Obesity → Low SpO2 + Hypertension → CVD (3-4 vars)")
print("=" * 60)
p2_patients = []
for idx, row in df.iterrows():
    if idx not in attn_indices:
        continue
    p = attn_map[idx]
    if (row['bmi_s1'] > 30 and  # obese
        row['avgsat'] < avgsat_med - 1 and  # low oxygen
        row['systbp'] > systbp_med and
        row['outcome_any_cvd'] == 1 and
        p['pred_label'] == 1):

        z_systbp = zscore(idx, 'sem:systbp__outcome_any_cvd')
        p2_patients.append({
            'idx': idx, 'bmi': row['bmi_s1'], 'avgsat': row['avgsat'],
            'systbp': row['systbp'], 'prob': p['prob_cvd'],
            'z_systbp': z_systbp, 'age': row['age_s1']
        })

p2_patients.sort(key=lambda x: -x['z_systbp'])
print(f"  Found {len(p2_patients)} patients")
for p in p2_patients[:5]:
    print(f"  Patient {p['idx']}: bmi={p['bmi']:.1f}, avgsat={p['avgsat']:.1f}, "
          f"systbp={p['systbp']:.0f}, age={p['age']:.0f}, prob={p['prob']:.3f}, z_systbp={p['z_systbp']:+.2f}")
results['P2'] = p2_patients[:5]

# ============ Export best candidates ============
print()
print("=" * 60)
print("BEST CANDIDATES FOR VISUALIZATION")
print("=" * 60)

# Pick 1 best from each pathway
best = []
for pw, patients in results.items():
    if patients:
        p = patients[0]
        best.append({'pathway': pw, **p})
        print(f"  {pw}: Patient {p['idx']}")

# Export these patients' full attention data
export_indices = set()
for pw, patients in results.items():
    for p in patients[:2]:  # top 2 from each
        export_indices.add(p['idx'])

export_patients = [p for p in attn_data if p['patient_idx'] in export_indices]

# Also include clinical data for these patients
clinical_cols = ['age_s1', 'gender', 'race', 'bmi_s1', 'systbp', 'diasbp',
                 'avgsat', 'ohga1', 'insuln1', 'hdl', 'lvh3_1', 'htnmed1',
                 'hf15', 'warf1', 'benzod1', 'sleepy02', 'naps02', 'sa15',
                 'smokstat_s1', 'alcoh', 'educat', 'asa15', 'ccb1', 'ace1',
                 'outcome_any_cvd']
clinical_cols = [c for c in clinical_cols if c in df.columns]

for p in export_patients:
    idx = p['patient_idx']
    if idx in df.index:
        row = df.loc[idx]
        p['clinical'] = {col: float(row[col]) if pd.notna(row[col]) else None for col in clinical_cols}

output = {
    'patients': export_patients,
    'population_stats': pop_stats,
    'pathway_cases': {pw: [p['idx'] for p in patients[:2]] for pw, patients in results.items()}
}

with open('src/patientData.json', 'w') as f:
    json.dump(output, f, indent=2)

print(f"\nExported {len(export_patients)} patients to patientData.json")
print(f"Pathway cases: {output['pathway_cases']}")
