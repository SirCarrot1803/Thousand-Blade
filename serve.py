"""
serve.py
Máy chủ Web cục bộ zero-dependency để chạy ứng dụng Vạn Kiếm Quy Tông (Web App).
Tự động thiết lập MIME types và mở trình duyệt.
"""

import http.server
import socketserver
import os
import sys
import webbrowser

PORT = 8000
DIRECTORY = os.path.dirname(os.path.abspath(__file__))

class CustomHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def end_headers(self):
        # Thiết lập CORS và các header tối ưu hiệu năng
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        super().end_headers()

def main():
    os.chdir(DIRECTORY)
    print("=" * 60)
    print("⚔️  VẠN KIẾM QUY TÔNG - HỆ THỐNG ĐIỀU KHIỂN 10.000 KIẾM 3D")
    print(f"    Thư mục phục vụ: {DIRECTORY}")
    print(f"    Đang khởi chạy Web Server tại: http://localhost:{PORT}/web_app/index.html")
    print("=" * 60)

    try:
        with socketserver.TCPServer(("", PORT), CustomHandler) as httpd:
            url = f"http://localhost:{PORT}/web_app/index.html"
            print(f"Mở trình duyệt: {url}")
            try:
                webbrowser.open(url)
            except Exception:
                pass
            print("Nhấn Ctrl+C để dừng máy chủ.")
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nĐã dừng máy chủ thành công.")
    except Exception as e:
        print(f"Lỗi khởi chạy máy chủ: {e}")

if __name__ == "__main__":
    main()
