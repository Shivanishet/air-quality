
from groq import Groq

from rag.config import GROQ_API_KEY
from rag.retrieve import retrieve_documents


GENERATION_MODEL = "openai/gpt-oss-120b"

AIR_QUALITY_KEYWORDS = [
    "air quality", "aqi", "pollution", "pollutant",
    "pm2.5", "pm10", "particulate matter",
    "nitrogen dioxide", "sulphur dioxide",
    "sulfur dioxide", "carbon monoxide", "ozone",
    "smog", "emissions", "air pollution",
    "exposure", "who guidelines"
]


def is_air_quality_question(question):
    question = question.lower()
    return any(keyword in question for keyword in AIR_QUALITY_KEYWORDS)


def generate_answer(question, location_context=""):
    question = question.strip()

    if not question:
        return "Please enter a question."

    context = ""

    if is_air_quality_question(question):
        print("Air-quality question detected. Retrieving documents...")

        try:
            documents = retrieve_documents(question, top_k=5)

            for document in documents:
                context += f"""
Source: {document['source']}
Page: {document['page']}
Content: {document['text']}
---
"""
        except Exception as error:
            print("RAG retrieval unavailable:", error)

    else:
        print("General question detected. Using general AI knowledge.")

    system_prompt = """
You are AIGuard, a friendly and intelligent general-purpose AI assistant.

Answer questions about programming, technology, science, education,
general knowledge, everyday topics, and air quality.

Use simple language and provide useful explanations.
When live location conditions are supplied, use them to answer questions
about the selected place, weather, air quality, and route estimates. Treat
those values as current estimates and do not invent missing measurements.

When air-quality reference information is available:
- Use it when relevant.
- Do not invent facts or statistics.
- Mention sources when appropriate.

For unrelated topics, answer normally.
Do not force answers to relate to air quality.
Do not provide medical diagnoses.
"""

    user_prompt = f"""
REFERENCE INFORMATION:
{context if context else "No reference documents provided. Use general knowledge."}

LIVE LOCATION CONDITIONS:
{location_context if location_context else "No location selected."}

USER QUESTION:
{question}
"""

    try:
        client = Groq(
            api_key=GROQ_API_KEY,
            timeout=30.0,
            max_retries=1
        )

        response = client.chat.completions.create(
            model=GENERATION_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt}
            ],
            temperature=0.5,
            max_tokens=700
        )

        answer = response.choices[0].message.content

        return answer if answer else "I couldn't generate an answer. Please try again."

    except Exception as error:
        print("Groq generation unavailable:", error)

        return (
            "I'm temporarily unable to generate an answer because "
            "the AI service is unavailable. Please try again shortly."
        )


if __name__ == "__main__":
    question = input("\nAsk AIGuard anything: ")

    print("\n========== AIGUARD ANSWER ==========\n")
    print(generate_answer(question))
