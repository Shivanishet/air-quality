from types import SimpleNamespace
import unittest
from unittest.mock import patch

from rag.answer import generate_answer


class GenerateAnswerTest(unittest.TestCase):
    @patch("rag.answer.retrieve_documents", return_value=[])
    @patch("rag.answer.Groq")
    def test_includes_saved_personal_context_in_ai_request(
        self,
        groq_client,
        _retrieve_documents,
    ):
        completion = groq_client.return_value.chat.completions.create
        completion.return_value.choices = [
            SimpleNamespace(
                message=SimpleNamespace(content="Consider a lower-exposure time.")
            )
        ]
        personal_context = (
            '{"health_profile":{"respiratory_sensitivity":"asthma"},'
            '"activity_preferences":{"activity":"walking"}}'
        )

        answer = generate_answer(
            "How should I plan a walk when air pollution is high?",
            personal_context=personal_context,
        )

        self.assertEqual(answer, "Consider a lower-exposure time.")
        messages = completion.call_args.kwargs["messages"]
        self.assertIn(personal_context, messages[1]["content"])
        self.assertIn("Do not infer a diagnosis", messages[0]["content"])
        self.assertIn("user-reported conditions, not indoor sensor", messages[0]["content"])


if __name__ == "__main__":
    unittest.main()
