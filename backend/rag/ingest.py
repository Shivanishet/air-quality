
import json
from pathlib import Path
from pypdf import PdfReader

BASE_DIR = Path(__file__).resolve().parent.parent

DOCUMENTS_DIR = BASE_DIR / "knowledge_base" / "documents"
OUTPUT_FILE = BASE_DIR / "knowledge_base" / "chunks.json"

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 150


def split_text(text):
    chunks = []
    start = 0

    while start < len(text):
        end = start + CHUNK_SIZE

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        start += CHUNK_SIZE - CHUNK_OVERLAP

    return chunks


def process_pdfs():
    pdf_files = list(DOCUMENTS_DIR.glob("*.pdf"))

    if not pdf_files:
        print("No PDF files found in knowledge_base/documents!")
        return

    all_chunks = []

    for pdf_file in pdf_files:
        print(f"\nProcessing: {pdf_file.name}")

        reader = PdfReader(str(pdf_file))

        for page_number, page in enumerate(reader.pages, start=1):
            text = page.extract_text() or ""

            if not text.strip():
                continue

            chunks = split_text(text)

            for chunk_number, chunk in enumerate(chunks, start=1):
                all_chunks.append({
                    "text": chunk,
                    "source": pdf_file.name,
                    "page": page_number,
                    "chunk": chunk_number
                })

        print(f"Pages processed: {len(reader.pages)}")

    OUTPUT_FILE.write_text(
        json.dumps(all_chunks, indent=4, ensure_ascii=False),
        encoding="utf-8"
    )

    print("\nPDF processing completed!")
    print(f"Total chunks created: {len(all_chunks)}")
    print(f"Output saved to: {OUTPUT_FILE}")


if __name__ == "__main__":
    process_pdfs()
