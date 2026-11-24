
import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GROQ_API_KEY = os.getenv("GROQ_API_KEY")

if not GEMINI_API_KEY:
    raise ValueError("Gemini API key not found in .env")

if not GROQ_API_KEY:
    raise ValueError("Groq API key not found in .env")

print("Gemini API key loaded successfully!")
print("Groq API key loaded successfully!")
