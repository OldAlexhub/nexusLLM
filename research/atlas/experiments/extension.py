"""Exploratory transfer of an unchanged panel to a new architecture after the SSD stage."""
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from campaign_atlas import *
import quality
def extend():
    # Same frozen prompt order, deterministic sparse direct path, one shot per question.
    # Above 120 cumulative worker seconds remaining cases are recorded only for accuracy.
    if files_for('qmoe')[0].drive!=home.drive:raise RuntimeError('SSD only')
    if not any(dest.glob('capacity-256-*.json')):raise RuntimeError('paired architecture check first')
    quality.evaluate('qmoe',batch=8)
if __name__=='__main__':
    wait_for_lock()
    with exclusive():extend()


