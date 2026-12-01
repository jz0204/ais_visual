"""Create the Golden Gate paired pilot figure. Requires Node 20+ and Matplotlib."""
import json
import subprocess
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.ticker import MultipleLocator

ROOT = Path(__file__).resolve().parents[1]
script = """
require('./dist/encounters');
const e=require('./dist/engine');
const c=e.prepare(AIS_CASES.find(s=>s.id==='golden-gate-approaches'));
const values=e.MODES.map(mode=>{
  const r=e.paired(c,{turn:20,speed:100,delay:2},mode);
  return [...r.changes.map(x=>[x.label,x.baseline,x.candidate]),
          ['Nearest of both',r.baseline.worst.distance,r.branch.worst.distance]];
});
console.log(JSON.stringify(values));
"""
values = json.loads(subprocess.check_output(["node", "-e", script], cwd=ROOT, text=True))
ink, dim, gain, loss = "#193831", "#52665e", "#08735a", "#a95333"
plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10})
fig, axes = plt.subplots(1, 2, figsize=(10.8, 4.6), sharex=True)
fig.patch.set_facecolor("#fbfcf8")
fig.subplots_adjust(left=.045, right=.98, top=.68, bottom=.22, wspace=.18)
fig.text(.045,.93,"The same turn under two traffic assumptions",size=19,color=ink,weight="bold")
fig.text(.045,.855,"Golden Gate approaches  ·  15 June 2023  ·  20° starboard after 2 minutes  ·  unchanged target speed",size=10,color=dim)
maximum = max(max(a,b) for group in values for _,a,b in group)
xmax = max(1.0, (int(maximum*5)+1)/5)
for ax, title, rows in zip(axes,["Forecast traffic","Recorded traffic"],values):
    ax.set_facecolor("#fbfcf8")
    ax.set_title(title,loc="left",size=13,weight="bold",color=ink,pad=9)
    ax.set_xlim(-.012*xmax,xmax*1.06)
    ax.set_ylim(-.46,2.6)
    ax.set_yticks([])
    ax.xaxis.set_major_locator(MultipleLocator(.2 if xmax<1.5 else .4))
    ax.tick_params(axis="x",colors=dim,length=3,labelsize=9)
    ax.grid(axis="x",color="#dce6de",linewidth=.7,linestyle="--")
    for sp in ["top","left","right"]:
        ax.spines[sp].set_visible(False)
    ax.spines["bottom"].set_color("#a7b8ac")
    for j,(label,reference,test) in enumerate(rows):
        y=2-j
        col=gain if test>reference else loss
        ax.text(.005*xmax,y+.25,label,size=9,color=ink,weight="bold" if j==2 else "normal")
        ax.plot([reference,test],[y,y],color=col,lw=2.3,zorder=2)
        ax.scatter([reference],[y],facecolor="#fbfcf8",edgecolor=ink,s=47,linewidth=1.4,zorder=3)
        ax.scatter([test],[y],color=col,s=44,marker="D",edgecolor="#fbfcf8",linewidth=.6,zorder=4)
        ax.text(xmax*1.045,y+.25,f"Δ {test-reference:+.3f}",ha="right",size=9,color=col)
    ax.set_xlabel("Closest passing distance (NM)",labelpad=6,color=dim,fontsize=9)
handles=[Line2D([],[],marker="o",ls="",markerfacecolor="#fbfcf8",markeredgecolor=ink,label="Hold course"),
         Line2D([],[],marker="D",ls="",color=ink,label="Test maneuver")]
fig.legend(handles=handles,loc="lower left",bbox_to_anchor=(.045,.040),frameon=False,ncol=2,
           fontsize=9,labelcolor=ink,handlelength=1,columnspacing=1.2,borderaxespad=0)
fig.text(.98,.054,"Δ = test minus hold   ·   15-minute horizon",ha="right",fontsize=9,color=dim)
out=ROOT/"dist"/"golden-gate-pilot.png"
fig.savefig(out,dpi=175,facecolor=fig.get_facecolor(),metadata={"Title":"Golden Gate paired encounter replay","Description":"Deterministic conditional model results; NOAA archived AIS, 15 June 2023."})
print(out.name)
