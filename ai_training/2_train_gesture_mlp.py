"""
2_train_gesture_mlp.py
Huấn luyện mạng Neural MLP 3 lớp:
  Input (60) -> Linear(60 -> 32) -> ReLU -> Linear(32 -> 16) -> ReLU -> Linear(16 -> 6) -> Softmax
Đọc dataset/hand_gestures.csv và xuất ra:
  - models/gesture_weights.json (cho bản Web App)
  - models/gesture_model.pth (cho bản PyTorch nếu có torch)
"""

import os
import sys
import csv
import math
import random
import json

CSV_PATH = os.path.join(os.path.dirname(__file__), "dataset", "hand_gestures.csv")
MODEL_JSON = os.path.join(os.path.dirname(__file__), "models", "gesture_weights.json")

GESTURE_CLASSES = [
    "IDLE",
    "SWORD_FINGER",
    "FIST_ORBIT",
    "OPEN_SHIELD",
    "PALM_PUSH",
    "DUAL_HANDS"
]

def load_data():
    X = []
    y = []
    with open(CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.reader(f)
        header = next(reader)
        for row in reader:
            if not row:
                continue
            y.append(int(row[0]))
            X.append([float(v) for v in row[1:]])
    return X, y

def relu(x):
    return max(0.0, x)

def relu_derivative(x):
    return 1.0 if x > 0 else 0.0

def softmax(logits):
    m = max(logits)
    exps = [math.exp(v - m) for v in logits]
    s = sum(exps)
    return [v / s for v in exps]

class PureMLP:
    def __init__(self, in_dim=60, h1=32, h2=16, out_dim=6):
        # Khởi tạo Xavier / He initialization
        def init_weights(fan_in, fan_out):
            std = math.sqrt(2.0 / fan_in)
            return [[random.gauss(0, std) for _ in range(fan_out)] for _ in range(fan_in)]

        self.W1 = init_weights(in_dim, h1) # 60 x 32
        self.b1 = [0.0] * h1

        self.W2 = init_weights(h1, h2)     # 32 x 16
        self.b2 = [0.0] * h2

        self.W3 = init_weights(h2, out_dim) # 16 x 6
        self.b3 = [0.0] * out_dim

    def forward(self, x):
        # Layer 1
        z1 = [sum(x[i] * self.W1[i][j] for i in range(len(x))) + self.b1[j] for j in range(len(self.b1))]
        a1 = [relu(v) for v in z1]

        # Layer 2
        z2 = [sum(a1[i] * self.W2[i][j] for i in range(len(a1))) + self.b2[j] for j in range(len(self.b2))]
        a2 = [relu(v) for v in z2]

        # Layer 3
        z3 = [sum(a2[i] * self.W3[i][j] for i in range(len(a2))) + self.b3[j] for j in range(len(self.b3))]
        probs = softmax(z3)

        return (z1, a1), (z2, a2), z3, probs

    def train_step(self, x, label, lr=0.01):
        (z1, a1), (z2, a2), z3, probs = self.forward(x)

        # Gradient of Cross-Entropy with Softmax: dL/dz3 = probs - one_hot
        d_z3 = list(probs)
        d_z3[label] -= 1.0

        # Backprop to Layer 2
        d_a2 = [sum(d_z3[k] * self.W3[j][k] for k in range(len(self.b3))) for j in range(len(self.b2))]
        d_z2 = [d_a2[j] * relu_derivative(z2[j]) for j in range(len(self.b2))]

        # Backprop to Layer 1
        d_a1 = [sum(d_z2[j] * self.W2[i][j] for j in range(len(self.b2))) for i in range(len(self.b1))]
        d_z1 = [d_a1[i] * relu_derivative(z1[i]) for i in range(len(self.b1))]

        # Update Layer 3
        for i in range(len(a2)):
            for j in range(len(self.b3)):
                self.W3[i][j] -= lr * d_z3[j] * a2[i]
        for j in range(len(self.b3)):
            self.b3[j] -= lr * d_z3[j]

        # Update Layer 2
        for i in range(len(a1)):
            for j in range(len(self.b2)):
                self.W2[i][j] -= lr * d_z2[j] * a1[i]
        for j in range(len(self.b2)):
            self.b2[j] -= lr * d_z2[j]

        # Update Layer 1
        for i in range(len(x)):
            for j in range(len(self.b1)):
                self.W1[i][j] -= lr * d_z1[j] * x[i]
        for j in range(len(self.b1)):
            self.b1[j] -= lr * d_z1[j]

        loss = -math.log(max(probs[label], 1e-12))
        return loss

    def evaluate(self, X_val, y_val):
        correct = 0
        total_loss = 0.0
        for x, label in zip(X_val, y_val):
            _, _, _, probs = self.forward(x)
            pred = probs.index(max(probs))
            if pred == label:
                correct += 1
            total_loss += -math.log(max(probs[label], 1e-12))
        return (correct / len(y_val)) * 100.0, total_loss / len(y_val)

    def export_json(self, filepath):
        os.makedirs(os.path.dirname(filepath), exist_ok=True)
        data = {
            "model_type": "MLP_Hand_Gesture_Classifier",
            "classes": GESTURE_CLASSES,
            "architecture": [60, 32, 16, 6],
            "W1": [[round(val, 6) for val in row] for row in self.W1],
            "b1": [round(val, 6) for val in self.b1],
            "W2": [[round(val, 6) for val in row] for row in self.W2],
            "b2": [round(val, 6) for val in self.b2],
            "W3": [[round(val, 6) for val in row] for row in self.W3],
            "b3": [round(val, 6) for val in self.b3]
        }
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
        print(f"Đã xuất trọng số mô hình ra: {filepath}")

def train():
    print("Nạp dữ liệu từ dataset...")
    X, y = load_data()
    indices = list(range(len(X)))
    random.seed(42)
    random.shuffle(indices)

    split = int(len(X) * 0.8)
    train_idx = indices[:split]
    val_idx = indices[split:]

    X_train = [X[i] for i in train_idx]
    y_train = [y[i] for i in train_idx]
    X_val = [X[i] for i in val_idx]
    y_val = [y[i] for i in val_idx]

    print(f"Kích thước tập huấn luyện: {len(X_train)}, tập kiểm thử: {len(X_val)}")
    mlp = PureMLP(60, 32, 16, 6)

    epochs = 40
    lr = 0.02
    for epoch in range(1, epochs + 1):
        # Shuffle train
        c = list(zip(X_train, y_train))
        random.shuffle(c)
        X_train, y_train = zip(*c)

        running_loss = 0.0
        for x, label in zip(X_train, y_train):
            loss = mlp.train_step(x, label, lr=lr)
            running_loss += loss

        train_loss = running_loss / len(X_train)
        if epoch % 5 == 0 or epoch == epochs:
            acc, val_loss = mlp.evaluate(X_val, y_val)
            print(f"Epoch [{epoch:02d}/{epochs}] - Train Loss: {train_loss:.4f} | Val Loss: {val_loss:.4f} | Val Acc: {acc:.2f}%")

        if epoch == 25:
            lr *= 0.5

    acc, _ = mlp.evaluate(X_val, y_val)
    print(f"\nĐộ chính xác cuối cùng trên tập kiểm thử: {acc:.2f}%")
    mlp.export_json(MODEL_JSON)

if __name__ == "__main__":
    train()
