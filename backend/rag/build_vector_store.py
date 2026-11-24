
import json
import time
from pathlib import Path

import chromadb
from google import genai
from google.genai import types
from google.genai.errors import ClientError, ServerError

from rag.config import GEMINI_API_KEY


BASE_DIR = Path(__file__).resolve().parent.parent

CHUNKS_FILE = BASE_DIR / "knowledge_base" / "chunks.json"
DB_PATH = BASE_DIR / "knowledge_base" / "chroma_db"

EMBEDDING_MODEL = "gemini-embedding-001"

BATCH_SIZE = 10
BATCH_DELAY = 8
MAX_RETRIES = 5


def build_vector_store():

    print("Loading text chunks...")

    with open(CHUNKS_FILE, "r", encoding="utf-8") as file:
        chunks = json.load(file)

    total = len(chunks)

    print(f"Total chunks loaded: {total}")

    client = genai.Client(api_key=GEMINI_API_KEY)

    chroma_client = chromadb.PersistentClient(
        path=str(DB_PATH)
    )

    collection = chroma_client.get_or_create_collection(
        name="air_quality_knowledge",
        metadata={"hnsw:space": "cosine"}
    )

    # Resume from the number of chunks already stored.
    start_index = collection.count()

    print(f"Already stored: {start_index} chunks")
    print(f"Remaining: {total - start_index} chunks")

    if start_index >= total:
        print("\nAll chunks are already stored!")
        client.close()
        return

    try:

        for start in range(start_index, total, BATCH_SIZE):

            batch = chunks[start:start + BATCH_SIZE]

            texts = [item["text"] for item in batch]

            print(
                f"\nEmbedding chunks {start + 1} "
                f"to {start + len(batch)} of {total}"
            )

            # Retry temporary API errors.
            for attempt in range(1, MAX_RETRIES + 1):

                try:

                    response = client.models.embed_content(
                        model=EMBEDDING_MODEL,
                        contents=texts,
                        config=types.EmbedContentConfig(
                            task_type="RETRIEVAL_DOCUMENT"
                        )
                    )

                    break

                except (ClientError, ServerError) as error:

                    if attempt == MAX_RETRIES:
                        raise

                    wait_time = 15 * attempt

                    print(
                        f"API error: {error}"
                    )

                    print(
                        f"Retry {attempt}/{MAX_RETRIES}. "
                        f"Waiting {wait_time} seconds..."
                    )

                    time.sleep(wait_time)

            embeddings = [
                embedding.values
                for embedding in response.embeddings
            ]

            ids = [
                f"chunk_{i}"
                for i in range(start, start + len(batch))
            ]

            metadatas = [
                {
                    "source": item["source"],
                    "page": item["page"],
                    "chunk": item["chunk"]
                }
                for item in batch
            ]

            collection.upsert(
                ids=ids,
                documents=texts,
                embeddings=embeddings,
                metadatas=metadatas
            )

            print(
                f"Batch stored successfully! "
                f"Total stored: {collection.count()}/{total}"
            )

            if start + BATCH_SIZE < total:
                time.sleep(BATCH_DELAY)

    finally:
        client.close()

    print("\nVector database creation completed!")

    print("Total stored chunks:", collection.count())

    print("Database location:", DB_PATH)


if __name__ == "__main__":
    build_vector_store()
