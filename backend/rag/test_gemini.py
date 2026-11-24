
from google import genai
from google.genai import types
from rag.config import GEMINI_API_KEY

print("Connecting to Gemini...")

client = genai.Client(
    api_key=GEMINI_API_KEY,
    http_options=types.HttpOptions(timeout=120000)
)

try:
    response = client.models.generate_content(
        model="gemini-3.5-flash",
        contents="Explain AQI in one short sentence.",
        config=types.GenerateContentConfig(
            max_output_tokens=50
        )
    )

    print("\nGemini connection successful!")
    print(response.text)

except Exception as e:
    print("\nGemini request failed:")
    print(type(e).__name__, str(e))

finally:
    client.close()
