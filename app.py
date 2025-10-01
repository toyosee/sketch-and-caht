from flask import Flask, render_template, request, jsonify, url_for
from flask_socketio import SocketIO, emit, join_room
from dotenv import load_dotenv
import os
import json
import uuid
from flask_cors import CORS

load_dotenv()  # Load environment variables from .env file

app = Flask(__name__)
CORS(app)

app.config['SECRET_KEY'] = os.getenv("SECRET_KEY")
app.config['PORT'] = os.getenv("PORT")
socketio = SocketIO(app, cors_allowed_origins="*")

# Folder to store saved canvases / versions
SAVE_FOLDER = "saved_canvases"
os.makedirs(SAVE_FOLDER, exist_ok=True)

# In-memory version tracking {canvas_id: [version_files]}
canvas_versions = {}

# --- Optional: rebuild versions from disk at startup ---
for fname in os.listdir(SAVE_FOLDER):
    if fname.endswith(".json"):
        parts = fname.split("_")
        if len(parts) >= 2:
            cid = "_".join(parts[:-1])
            canvas_versions.setdefault(cid, []).append(fname)

@app.route("/")
def index():
    return render_template("fabrics.html")  # load your whiteboard HTML

# Save canvas JSON to server
@app.route("/save_canvas", methods=["POST"])
def save_canvas():
    data = request.get_json()
    if not data:
        return jsonify({"status": "error", "msg": "No data received"}), 400

    canvas_json = data.get("canvas_json")
    if not canvas_json:
        return jsonify({"status": "error", "msg": "No canvas data provided"}), 400

    canvas_id = data.get("canvas_id") or str(uuid.uuid4())

    filename = f"{canvas_id}_{len(canvas_versions.get(canvas_id, [])) + 1}.json"
    path = os.path.join(SAVE_FOLDER, filename)

    with open(path, "w") as f:
        json.dump(canvas_json, f)

    # Track versions
    canvas_versions.setdefault(canvas_id, []).append(filename)

    shareable_link = url_for('load_canvas', canvas_id=canvas_id, version=len(canvas_versions[canvas_id]), _external=True)
    return jsonify({"status": "success", "canvas_id": canvas_id, "link": shareable_link})

# Load a specific version
@app.route("/load_canvas/<canvas_id>/<int:version>", methods=["GET"])
def load_canvas(canvas_id, version):
    versions = canvas_versions.get(canvas_id, [])
    if version <= 0 or version > len(versions):
        return jsonify({"error": "Invalid version"}), 400

    path = os.path.join(SAVE_FOLDER, versions[version - 1])
    with open(path, "r") as f:
        canvas_json = json.load(f)
    return jsonify({"canvas_json": canvas_json, "canvas_id": canvas_id})

@app.route("/load_canvas/<canvas_id>/latest_version_number", methods=["GET"])
def latest_version_number(canvas_id):
    versions = canvas_versions.get(canvas_id, [])
    return jsonify({"latest_version": len(versions)})


# Real-time collaboration via SocketIO
@socketio.on("join_room")
def handle_join(data):
    room = data.get("room")
    if room:
        join_room(room)
        emit("user_joined", {"msg": f"A user joined room {room}"}, room=room)

@socketio.on("canvas_update")
def handle_canvas_update(data):
    room = data.get("room")
    if room:
        emit("canvas_update", data, room=room, include_self=False)

# Chat functionality
@socketio.on("chat_message")
def handle_chat_message(data):
    room = data.get("room")
    message = data.get("message")
    username = data.get("username", "Anonymous")
    emit("chat_message", {"username": username, "message": message}, room=room)


if __name__ == "__main__":
    socketio.run(app, host='0.0.0.0', port=app.config['PORT'], debug=True)
