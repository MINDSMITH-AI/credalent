# AIV-P1-418 throwaway probe: a deliberate command injection so CodeQL raises a new high alert. Never merged.
import os

from flask import Flask, request

app = Flask(__name__)


@app.route("/probe")
def probe():
    os.system("echo " + request.args.get("x", ""))
    return "ok"
