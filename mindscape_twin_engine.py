"""
MindScape AI - Digital Twin Reference Engine
============================================
A reproducible reference implementation for the proposal
"A Reproducible Multimodal Digital-Twin Framework for Environmental Cognitive
Load Modeling and Early Risk Stratification of Depression, Burnout, and Stress
in Higher Education."

This single module:
  1. generates a seeded multimodal student x day panel (physiological,
     behavioral, environmental, academic);
  2. computes the Cognitive Environmental Noise Index (CENI);
  3. calibrates outcomes (burnout, PHQ-9, GAD-7) to realistic prevalence;
  4. trains a logistic early-risk-stratification model with a participant-level
     split and reports discrimination and calibration;
  5. produces publication-quality figures (navy / serif house style); and
  6. renders a digital-twin animation (GIF) of one student across the term.

Run:
    pip install numpy pandas scikit-learn matplotlib
    python mindscape_twin_engine.py --students 400 --days 182 --seed 2026

Outputs are written to ./mindscape_out/.

(c) Blockchain Data Intelligence Lab 2026 - All rights reserved
"""
from __future__ import annotations
import argparse
import os
import numpy as np
import pandas as pd
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from matplotlib.animation import FuncAnimation, PillowWriter
import matplotlib.font_manager as fm

# --------------------------------------------------------------------------
# House style
# --------------------------------------------------------------------------
NAVY, STEEL, MIST, PALE, FOG = "#001E44", "#3E5C8A", "#6E8CB0", "#A9C0DA", "#D6E0EC"
GOLD, RUST, TEAL = "#C9A227", "#9C3B22", "#2E7D8A"
SEQ = LinearSegmentedColormap.from_list("navyseq", ["#EAF0F7", PALE, STEEL, NAVY])
RISK = LinearSegmentedColormap.from_list("risk", [FOG, "#C9A15A", RUST])
for fam in ("Times New Roman", "Nimbus Roman", "DejaVu Serif"):
    if any(fam in f.name for f in fm.fontManager.ttflist):
        plt.rcParams["font.serif"] = [fam]
        break
plt.rcParams.update({
    "font.family": "serif", "axes.edgecolor": NAVY, "axes.labelcolor": NAVY,
    "text.color": NAVY, "xtick.color": NAVY, "ytick.color": NAVY,
    "axes.titlecolor": NAVY, "axes.linewidth": 0.9, "figure.dpi": 130,
    "axes.grid": True, "grid.color": "#E9EEF4",
})

ZONES = ["Residence Hall", "Library", "Academic Building",
         "Recreation Center", "Dining Facility", "Off-Campus"]
ZP = {"Residence Hall": (60, .55, 22), "Library": (44, .95, 10),
      "Academic Building": (55, .70, 30), "Recreation Center": (70, .60, 14),
      "Dining Facility": (68, .80, 18), "Off-Campus": (50, .30, 20)}

# Ground-truth structural coefficients (recovered by downstream estimators)
TRUE = dict(beta_ceni_burnout=0.35, beta_screen=0.20, beta_sleep=-1.5)


def exam_stress(day, D):
    f = day / D
    s = np.zeros_like(f, dtype=float)
    s[(f > 0.32) & (f < 0.40)] = 8.0
    s[(f > 0.62) & (f < 0.70)] = 8.0
    s[(f > 0.88) & (f < 0.98)] = 15.0
    return s


def generate(n_students=400, n_days=182, noise=1.0, seed=2026):
    """Return a tidy long-format multimodal panel with a known causal structure."""
    rng = np.random.default_rng(seed)
    days = np.arange(n_days)
    ex_day = exam_stress(days, n_days)
    rows = []
    disp = rng.normal(0, 1, n_students)            # stable disposition (confounder)
    for s in range(n_students):
        zi = rng.integers(0, 6, n_days)
        leq0 = np.array([ZP[ZONES[z]][0] for z in zi])
        occ0 = np.array([ZP[ZONES[z]][1] for z in zi])
        ntf0 = np.array([ZP[ZONES[z]][2] for z in zi])
        leq = np.clip(leq0 + 0.04 * ex_day + noise * rng.normal(0, 4, n_days), 35, 90)
        occ = np.clip(occ0 + 0.02 * ex_day + noise * rng.normal(0, .12, n_days), .05, 1.5)
        ntf = np.clip(ntf0 + 0.6 * ex_day + noise * rng.normal(0, 6, n_days), 0, 60)
        csw = np.clip(0.45 * ntf + noise * rng.normal(0, 3, n_days), 0, 30)
        hrv = np.clip(62 - 0.18 * (leq - 50) + noise * rng.normal(0, 6, n_days), 20, 110)
        A = 0.4 * ((leq - 52) / 12) + 0.3 * ((leq - 52) / 12)
        Dd = (occ - 0.6) / 0.28
        I = (ntf - 22) / 12 + (csw - 12) / 7
        ceni = np.clip(47 + 15 * (0.45 * A + 0.30 * Dd + 0.25 * I) + noise * rng.normal(0, 3, n_days), 0, 100)
        sleep = np.clip(7.6 - 0.05 * (leq - 50) - 0.04 * ex_day - 0.4 * disp[s]
                        + noise * rng.normal(0, .8, n_days), 3, 10)
        sreg = np.clip(0.75 - 0.0025 * ceni - 0.01 * ex_day + noise * rng.normal(0, .1, n_days), 0, 1)
        frag = np.clip(0.18 * I + 0.04 * ntf + noise * rng.normal(0, 2, n_days), 0, 20)
        scr = np.clip(4 + 0.06 * ntf + noise * rng.normal(0, 2, n_days), 0, 14)
        ceni_lag = np.roll(ceni, 1); ceni_lag[0] = ceni[0]
        burn = np.clip(34 + TRUE["beta_ceni_burnout"] * ceni_lag + TRUE["beta_screen"] * (scr * 2)
                       + TRUE["beta_sleep"] * sleep + ex_day + 8 * disp[s]
                       + noise * rng.normal(0, 13, n_days), 0, 100)
        phq = np.clip(1.5 + 0.06 * ceni + 0.10 * burn - 3 * sreg + 2.5 * disp[s]
                      + noise * rng.normal(0, 3.2, n_days), 0, 27)
        gad = np.clip(0.5 + 0.05 * ceni + 0.10 * burn + 0.10 * frag + 2 * disp[s]
                      + noise * rng.normal(0, 3.0, n_days), 0, 21)
        rows.append(pd.DataFrame(dict(
            participant=s, day=days, zone=zi, leq=leq, occupancy=occ, notif=ntf,
            context_switch=csw, hrv=hrv, sleep=sleep, sleep_reg=sreg, fragmentation=frag,
            screen=scr, ceni=ceni, ceni_lag1=ceni_lag, exam=ex_day, disposition=disp[s],
            burnout=burn, phq9=phq, gad7=gad)))
    df = pd.concat(rows, ignore_index=True)
    # rolling 7-day CENI per participant
    df["ceni_roll7"] = (df.groupby("participant")["ceni"]
                        .transform(lambda s: s.rolling(7, min_periods=1).mean()))
    return df


# --------------------------------------------------------------------------
# Risk stratification
# --------------------------------------------------------------------------
def risk_models(df):
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from sklearn.model_selection import GroupShuffleSplit
    from sklearn.metrics import roc_auc_score, brier_score_loss
    feats = ["ceni_roll7", "sleep", "screen", "fragmentation", "hrv", "exam"]
    targets = {"burnout": ("burnout", 60), "depression": ("phq9", 10), "anxiety": ("gad7", 10)}
    X = df[feats].values
    groups = df["participant"].values
    out = {}
    tr, te = next(GroupShuffleSplit(1, test_size=0.3, random_state=1).split(X, groups, groups))
    sc = StandardScaler().fit(X[tr])
    Xtr, Xte = sc.transform(X[tr]), sc.transform(X[te])
    for name, (col, thr) in targets.items():
        y = (df[col].values >= thr).astype(int)
        m = LogisticRegression(max_iter=500).fit(Xtr, y[tr])
        p = m.predict_proba(Xte)[:, 1]
        out[name] = dict(auroc=roc_auc_score(y[te], p), brier=brier_score_loss(y[te], p),
                         prevalence=float(y.mean()), model=m, scaler=sc, feats=feats)
    return out


# --------------------------------------------------------------------------
# Figures
# --------------------------------------------------------------------------
def _foot(fig):
    fig.text(0.99, 0.01, "\u00A9 Blockchain Data Intelligence Lab 2026",
             ha="right", va="bottom", fontsize=7, color=MIST, style="italic")


def figures(df, risks, outdir):
    # 1. CENI distribution
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.hist(df["ceni"], bins=45, color=STEEL, edgecolor="white", density=True)
    ax.set_title("Distribution of the Cognitive Environmental Noise Index", fontweight="bold")
    ax.set_xlabel("CENI (0 to 100)"); ax.set_ylabel("Density")
    _foot(fig); fig.tight_layout(); fig.savefig(f"{outdir}/fig1_ceni.png", bbox_inches="tight"); plt.close(fig)

    # 2. CENI -> burnout
    s = df.sample(min(6000, len(df)), random_state=1)
    fig, ax = plt.subplots(figsize=(7, 4))
    ax.scatter(s["ceni_lag1"], s["burnout"], s=6, color=STEEL, alpha=.25, edgecolors="none")
    z = np.polyfit(df["ceni_lag1"], df["burnout"], 1)
    xs = np.linspace(0, 100, 50)
    ax.plot(xs, np.polyval(z, xs), color=GOLD, lw=2.4, label=f"slope = {z[0]:.2f}")
    ax.set_title("Lagged CENI versus burnout", fontweight="bold")
    ax.set_xlabel("CENI (previous day)"); ax.set_ylabel("Burnout"); ax.legend(frameon=False)
    _foot(fig); fig.tight_layout(); fig.savefig(f"{outdir}/fig2_ceni_burnout.png", bbox_inches="tight"); plt.close(fig)

    # 3. correlation heatmap
    cols = ["ceni", "burnout", "phq9", "gad7", "sleep"]
    c = df[cols].corr()
    fig, ax = plt.subplots(figsize=(5.6, 4.8))
    im = ax.imshow(c, cmap=SEQ, vmin=-1, vmax=1)
    lab = ["CENI", "Burnout", "PHQ-9", "GAD-7", "Sleep"]
    ax.set_xticks(range(5)); ax.set_yticks(range(5))
    ax.set_xticklabels(lab, rotation=30, ha="right"); ax.set_yticklabels(lab)
    for i in range(5):
        for j in range(5):
            ax.text(j, i, f"{c.iloc[i, j]:.2f}", ha="center", va="center",
                    color="white" if abs(c.iloc[i, j]) > .5 else NAVY, fontsize=8)
    ax.set_title("Correlation matrix", fontweight="bold"); fig.colorbar(im, fraction=.046, pad=.04)
    _foot(fig); fig.tight_layout(); fig.savefig(f"{outdir}/fig3_corr.png", bbox_inches="tight"); plt.close(fig)

    # 4. risk model performance
    fig, ax = plt.subplots(figsize=(7, 4))
    names = list(risks); aurocs = [risks[n]["auroc"] for n in names]
    ax.bar(names, aurocs, color=[RUST, "#C0791F", STEEL], edgecolor=NAVY)
    for i, v in enumerate(aurocs):
        ax.text(i, v + .005, f"{v:.3f}", ha="center", fontsize=10)
    ax.set_ylim(.5, .85); ax.set_ylabel("ROC-AUC (held out by participant)")
    ax.set_title("Early risk stratification performance", fontweight="bold")
    _foot(fig); fig.tight_layout(); fig.savefig(f"{outdir}/fig4_risk_auc.png", bbox_inches="tight"); plt.close(fig)
    return [f"{outdir}/fig{i}" for i in range(1, 5)]


# --------------------------------------------------------------------------
# Digital-twin animation
# --------------------------------------------------------------------------
def animate_twin(df, risks, outdir, pid=0, fps=18):
    d = df[df["participant"] == pid].reset_index(drop=True)
    D = len(d)
    rb = risks["burnout"]; m, sc = rb["model"], rb["scaler"]; feats = rb["feats"]
    P = m.predict_proba(sc.transform(d[feats].values))[:, 1]

    fig = plt.figure(figsize=(11, 5.2))
    gs = fig.add_gridspec(2, 2, width_ratios=[1, 1.5], height_ratios=[1, 1])
    axg = fig.add_subplot(gs[:, 0]); axg.axis("off")
    axt = fig.add_subplot(gs[0, 1]); axr = fig.add_subplot(gs[1, 1])
    fig.suptitle(f"MindScape AI Digital Twin  \u00B7  Student S{pid+1:04d}",
                 color=NAVY, fontsize=15, fontweight="bold")

    axt.plot(d["day"], d["ceni"], color=NAVY, lw=1.6, label="CENI")
    axt.plot(d["day"], d["burnout"], color=RUST, lw=1.4, alpha=.85, label="Burnout")
    axt.set_xlim(0, D - 1); axt.set_ylim(0, 100); axt.set_ylabel("0 to 100")
    axt.legend(frameon=False, fontsize=8, loc="upper left")
    mk1, = axt.plot([], [], "o", color=NAVY, ms=7)
    vline = axt.axvline(0, color=GOLD, lw=1.6)

    axr.plot(d["day"], P * 100, color=GOLD, lw=1.8)
    axr.fill_between(d["day"], 0, P * 100, color=GOLD, alpha=.12)
    axr.set_xlim(0, D - 1); axr.set_ylim(0, 100); axr.set_ylabel("Burnout risk (%)")
    axr.set_xlabel("Day"); mk2, = axr.plot([], [], "o", color=GOLD, ms=7)
    vline2 = axr.axvline(0, color=GOLD, lw=1.6)

    def gauge(ax, cx, cy, r, frac, color, label, val):
        th = np.linspace(0.75 * np.pi, 2.25 * np.pi, 100)
        ax.plot(cx + r * np.cos(th), cy + r * np.sin(th), color="#E8EEF5", lw=9, solid_capstyle="round")
        th2 = np.linspace(0.75 * np.pi, 0.75 * np.pi + 1.5 * np.pi * frac, 100)
        ax.plot(cx + r * np.cos(th2), cy + r * np.sin(th2), color=color, lw=9, solid_capstyle="round")
        ax.text(cx, cy + .02, val, ha="center", va="center", fontsize=15, fontweight="bold", color=color)
        ax.text(cx, cy - r - .12, label, ha="center", fontsize=9, color=STEEL)

    def draw(i):
        axg.clear(); axg.axis("off"); axg.set_xlim(0, 1); axg.set_ylim(0, 1)
        gauge(axg, .30, .72, .17, d["ceni"][i] / 100, NAVY, "CENI", f"{d['ceni'][i]:.0f}")
        gauge(axg, .72, .72, .15, d["sleep"][i] / 10, TEAL, "Sleep", f"{d['sleep'][i]:.1f}")
        gauge(axg, .50, .30, .17, P[i], GOLD, "Burnout risk", f"{P[i]*100:.0f}%")
        axg.text(.5, .98, f"Day {d['day'][i]+1} of {D}", ha="center", fontsize=11, color=NAVY, fontweight="bold")
        mk1.set_data([d["day"][i]], [d["ceni"][i]]); mk2.set_data([d["day"][i]], [P[i] * 100])
        vline.set_xdata([d["day"][i]]); vline2.set_xdata([d["day"][i]])
        return mk1, mk2, vline, vline2

    anim = FuncAnimation(fig, draw, frames=range(0, D, 1), interval=1000 / fps, blit=False)
    path = f"{outdir}/twin_animation.gif"
    anim.save(path, writer=PillowWriter(fps=fps))
    plt.close(fig)
    return path


# --------------------------------------------------------------------------
def main():
    ap = argparse.ArgumentParser(description="MindScape AI digital-twin reference engine")
    ap.add_argument("--students", type=int, default=400)
    ap.add_argument("--days", type=int, default=182)
    ap.add_argument("--noise", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--outdir", default="mindscape_out")
    ap.add_argument("--no-anim", action="store_true", help="skip the animation (faster)")
    args = ap.parse_args()
    os.makedirs(args.outdir, exist_ok=True)

    print(f"[1/4] generating {args.students} students x {args.days} days ...")
    df = generate(args.students, args.days, args.noise, args.seed)
    df.to_csv(f"{args.outdir}/synthetic_panel.csv.gz", index=False, compression="gzip")

    print("[2/4] training risk-stratification models ...")
    risks = risk_models(df)
    for n, r in risks.items():
        print(f"      {n:11s} AUROC={r['auroc']:.3f}  Brier={r['brier']:.3f}  prevalence={r['prevalence']*100:.1f}%")

    print("[3/4] publication figures ...")
    figures(df, risks, args.outdir)

    if not args.no_anim:
        print("[4/4] rendering digital-twin animation ...")
        animate_twin(df, risks, args.outdir, pid=0)
    print(f"done. outputs in ./{args.outdir}/")


if __name__ == "__main__":
    main()
