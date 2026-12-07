from copy import deepcopy
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from app import app


class FakeConversations:
    def __init__(self):
        self.documents = []

    def create_index(self, *args, **kwargs):
        return kwargs.get("name", "assistant_conversations_user_id_unique")

    def find_one(self, query, projection=None):
        return deepcopy(next(
            (
                document for document in self.documents
                if document.get("user_id") == query.get("user_id")
            ),
            None,
        ))

    def update_one(self, query, update, upsert=False):
        document = next(
            (
                item for item in self.documents
                if item.get("user_id") == query.get("user_id")
            ),
            None,
        )
        request_filter = query.get("messages.request_id")
        if document is not None and request_filter:
            request_id = request_filter["$ne"]
            if any(
                message.get("request_id") == request_id
                for message in document.get("messages", [])
            ):
                return SimpleNamespace(
                    matched_count=0,
                    upserted_id=None,
                    acknowledged=True,
                )
        if document is None and upsert:
            document = {"user_id": query["user_id"], "messages": []}
            self.documents.append(document)
        if document is None:
            return SimpleNamespace(
                matched_count=0,
                upserted_id=None,
                acknowledged=True,
            )

        document["messages"].extend(deepcopy(update["$push"]["messages"]["$each"]))
        document["messages"] = document["messages"][-1000:]
        document.update(deepcopy(update.get("$setOnInsert", {})))
        document.update(deepcopy(update.get("$set", {})))
        return SimpleNamespace(
            matched_count=1,
            upserted_id=None,
            acknowledged=True,
        )

    def delete_one(self, query):
        original_count = len(self.documents)
        self.documents = [
            item for item in self.documents
            if item.get("user_id") != query.get("user_id")
        ]
        return SimpleNamespace(deleted_count=original_count - len(self.documents))


class FakeDatabase:
    def __init__(self):
        self.conversations = FakeConversations()

    def __getitem__(self, name):
        if name != "assistant_conversations":
            raise KeyError(name)
        return self.conversations


class AssistantConversationTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.database = FakeDatabase()
        self.session_user_id = "account-one"
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = self.session_user_id
        self.auth_patch = patch("app.is_current_session", return_value=True)
        self.auth_patch.start()
        self.database_patch = patch("app.get_database", return_value=self.database)
        self.database_patch.start()
        self.preferences_patch = patch(
            "app.get_authenticated_preference_document",
            return_value={"health_profile": {"full_name": "Test User"}},
        )
        self.preferences_patch.start()

    def tearDown(self):
        self.preferences_patch.stop()
        self.database_patch.stop()
        self.auth_patch.stop()

    def test_chat_saves_ordered_messages_and_reuses_duplicate_request(self):
        request_id = "test-request-1"
        with patch("app.generate_answer", return_value="Air-quality answer") as generate:
            first = self.client.post("/api/ask", json={
                "question": "What is PM2.5?",
                "request_id": request_id,
            })
            retry = self.client.post("/api/ask", json={
                "question": "What is PM2.5?",
                "request_id": request_id,
            })

        self.assertEqual(first.status_code, 200)
        self.assertEqual(retry.status_code, 200)
        self.assertEqual(generate.call_count, 1)
        self.assertEqual(
            [message["role"] for message in first.json["messages"]],
            ["user", "assistant"],
        )
        history = self.client.get("/api/assistant/conversation")
        self.assertEqual(len(history.json["messages"]), 2)

    def test_history_is_scoped_to_session_user_and_clear_only_removes_that_users_chat(self):
        self.database.conversations.documents.extend([
            {
                "user_id": "account-one",
                "messages": [{"request_id": "one", "role": "user", "content": "One"}],
            },
            {
                "user_id": "account-two",
                "messages": [{"request_id": "two", "role": "user", "content": "Two"}],
            },
        ])

        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "account-two"
        history = self.client.get("/api/assistant/conversation")
        self.assertEqual([item["content"] for item in history.json["messages"]], ["Two"])

        cleared = self.client.delete("/api/assistant/conversation")
        self.assertEqual(cleared.status_code, 200)
        self.assertEqual(
            [item["user_id"] for item in self.database.conversations.documents],
            ["account-one"],
        )

    def test_failed_answer_does_not_add_partial_history(self):
        with patch("app.generate_answer", side_effect=RuntimeError("RAG unavailable")):
            response = self.client.post("/api/ask", json={
                "question": "What is PM2.5?",
                "request_id": "failed-request",
            })

        self.assertEqual(response.status_code, 500)
        self.assertEqual(
            self.client.get("/api/assistant/conversation").json["messages"],
            [],
        )


if __name__ == "__main__":
    unittest.main()
