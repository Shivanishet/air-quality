import os
import unittest
from unittest.mock import patch

from database.connection import (
    DEFAULT_DB_NAME,
    TEST_DB_NAME,
    clear_mongo_client_cache,
    get_database,
    get_mongo_configuration,
)


class MongoConfigurationTest(unittest.TestCase):
    def tearDown(self):
        clear_mongo_client_cache()

    def test_test_mode_requires_test_uri_instead_of_falling_back(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGO_URI": "mongodb://production.example/aiguard_db",
                "MONGO_DB_NAME": "aiguard_db",
                "MONGODB_TEST_URI": "",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "MONGODB_TEST_URI is required"):
                get_mongo_configuration()
            with patch("database.connection._cached_mongo_client") as mongo_client:
                with self.assertRaisesRegex(RuntimeError, "MONGODB_TEST_URI is required"):
                    get_database()
                mongo_client.assert_not_called()

    def test_valid_test_uri_selects_only_the_fixed_test_database(self):
        test_uri = (
            "mongodb+srv://test-user:test-pass@test.example/"
            "aiguard_test_db?retryWrites=true&w=majority"
        )
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGODB_TEST_URI": test_uri,
                "MONGO_URI": "mongodb://production.example/aiguard_db",
                "MONGO_DB_NAME": "aiguard_db",
            },
            clear=True,
        ):
            self.assertEqual(
                get_mongo_configuration(),
                (test_uri, TEST_DB_NAME),
            )
            with patch("database.connection._cached_mongo_client") as mongo_client:
                get_database()
            mongo_client.assert_called_once_with(test_uri)
            mongo_client.return_value.__getitem__.assert_called_once_with(TEST_DB_NAME)

    def test_test_uri_cannot_target_default_production_database(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGODB_TEST_URI": "mongodb://test.example/aiguard_db",
                "MONGO_DB_NAME": "aiguard_db",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "must target aiguard_test_db"):
                get_mongo_configuration()

    def test_test_uri_cannot_target_another_configured_production_database(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGODB_TEST_URI": "mongodb://test.example/customer_data",
                "MONGO_DB_NAME": "customer_data",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "must target aiguard_test_db"):
                get_mongo_configuration()

    def test_test_database_cannot_equal_configured_production_database(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGODB_TEST_URI": "mongodb://test.example/aiguard_test_db",
                "MONGO_DB_NAME": TEST_DB_NAME,
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "must differ"):
                get_mongo_configuration()

    def test_test_mode_requires_a_valid_mongodb_uri(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "true",
                "MONGODB_TEST_URI": "https://not-mongodb.example/aiguard_test_db",
                "MONGO_DB_NAME": "aiguard_db",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "valid MongoDB URI"):
                get_mongo_configuration()

    def test_invalid_test_mode_value_fails_closed(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "treu",
                "MONGO_URI": "mongodb://development.example/aiguard_db",
            },
            clear=True,
        ):
            with self.assertRaisesRegex(RuntimeError, "must be a boolean"):
                get_mongo_configuration()

    def test_development_configuration_remains_unchanged(self):
        development_uri = "mongodb://development.example"
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "false",
                "MONGO_URI": development_uri,
                "MONGO_DB_NAME": "",
                "MONGODB_TEST_URI": "mongodb://ignored.example/aiguard_test_db",
            },
            clear=True,
        ):
            self.assertEqual(
                get_mongo_configuration(),
                (development_uri, DEFAULT_DB_NAME),
            )

    def test_custom_development_database_remains_unchanged(self):
        with patch.dict(
            os.environ,
            {
                "MONGODB_TEST_MODE": "false",
                "MONGO_URI": "mongodb://development.example",
                "MONGO_DB_NAME": "aiguard_dev",
            },
            clear=True,
        ):
            self.assertEqual(
                get_mongo_configuration(),
                ("mongodb://development.example", "aiguard_dev"),
            )
