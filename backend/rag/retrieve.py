
from pathlib import Path

import chromadb
from google import genai
from google.genai import types

from rag.config import GEMINI_API_KEY


BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "knowledge_base" / "chroma_db"

EMBEDDING_MODEL = "gemini-embedding-001"
COLLECTION_NAME = "air_quality_knowledge"


def retrieve_documents(question, top_k=5):

    # Connect to ChromaDB
    chroma_client = chromadb.PersistentClient(
        path=str(DB_PATH)
    )

    collection = chroma_client.get_collection(
        name=COLLECTION_NAME
    )

    # Create Gemini client
    client = genai.Client(
        api_key=GEMINI_API_KEY
    )

    try:
        # Convert the question into an embedding
        response = client.models.embed_content(
            model=EMBEDDING_MODEL,
            contents=question,
            config=types.EmbedContentConfig(
                task_type="RETRIEVAL_QUERY"
            )
        )

        query_embedding = response.embeddings[0].values

        # Search for the most relevant documents
        results = collection.query(
            query_embeddings=[query_embedding],
            n_results=min(top_k, collection.count()),
            include=["documents", "metadatas", "distances"]
        )

        retrieved_documents = []

        for i in range(len(results["documents"][0])):

            retrieved_documents.append({
                "text": results["documents"][0][i],
                "source": results["metadatas"][0][i]["source"],
                "page": results["metadatas"][0][i]["page"],
                "distance": results["distances"][0][i]
            })

        return retrieved_documents

    finally:
        client.close()


if __name__ == "__main__":

    question = input("\nAsk an air quality question: ")

    documents = retrieve_documents(question)

    print("\nRelevant information retrieved:\n")

    for index, document in enumerate(documents, start=1):

        print(f"\n--- Result {index} ---")
        print("Source:", document["source"])
        print("Page:", document["page"])
        print("Distance:", round(document["distance"], 4))
        print("Content:", document["text"][:700])
