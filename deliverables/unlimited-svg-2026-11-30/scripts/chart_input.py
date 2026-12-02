"""A labelled bar chart as a raster input (the figure kind with words and numbers)."""
import sys
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
visits = [120, 135, 160, 150, 190, 230]
fig, ax = plt.subplots(figsize=(8, 6), dpi=128)
bars = ax.bar(months, visits, color="#3b82f6")
ax.set_title("Monthly visitors", fontsize=18)
ax.set_xlabel("Month", fontsize=13)
ax.set_ylabel("Visitors (thousands)", fontsize=13)
ax.set_ylim(0, 260)
for b, v in zip(bars, visits):
    ax.text(b.get_x() + b.get_width() / 2, v + 4, str(v), ha="center", fontsize=12)
ax.spines[["top", "right"]].set_visible(False)
fig.tight_layout()
fig.savefig(sys.argv[1], facecolor="white")
