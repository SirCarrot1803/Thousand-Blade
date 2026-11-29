"""
python_sword_swarm_ar.py (V2 Redirect)
Theo kế hoạch V2: Loại bỏ hoàn toàn vẽ 2D bằng OpenCV.
Chuyển hướng trực tiếp sang cửa sổ đồ họa 3D ModernGL thực thụ (python_app/main_moderngl.py).
"""

import os
import sys

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PYTHON_APP_DIR = os.path.join(ROOT_DIR, "python_app")
if PYTHON_APP_DIR not in sys.path:
    sys.path.insert(0, PYTHON_APP_DIR)

from main_moderngl import main

if __name__ == "__main__":
    print("ℹ️  Phiên bản V2 sử dụng GPU 3D Pipeline thực thụ (ModernGL) thay cho vẽ 2D OpenCV.")
    main()
