import unittest
from unittest.mock import MagicMock, patch

import pandas as pd
import requests

from app import app


class LocationMonitoringTest(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        self.auth_patch = patch("app.is_current_session", return_value=True)
        self.auth_patch.start()
        with self.client.session_transaction() as browser_session:
            browser_session["user_id"] = "location-test-user"

    def tearDown(self):
        self.auth_patch.stop()

    @staticmethod
    def live_data():
        now = (
            pd.Timestamp.now(tz="Asia/Kolkata")
            .tz_localize(None)
            .floor("h")
        )
        return pd.DataFrame(
            [
                {
                    "time": now - pd.Timedelta(hours=47 - index),
                    "us_aqi": 42.0 + index / 10,
                    "pm2_5": 10.0,
                    "pm10": 20.0,
                    "carbon_monoxide": 100.0,
                    "nitrogen_dioxide": 4.0,
                    "sulphur_dioxide": 2.0,
                    "ozone": 30.0,
                }
                for index in range(48)
            ]
        )

    def test_current_aqi_passes_distinct_requested_coordinates_to_provider(self):
        requested_locations = []

        def capture_location(latitude, longitude, timezone):
            requested_locations.append((latitude, longitude, timezone))
            return self.live_data()

        with patch("app.fetch_live_data", side_effect=capture_location):
            first = self.client.get(
                "/api/current?latitude=12.97&longitude=77.59&city=Indiranagar"
            )
            second = self.client.get(
                "/api/current?latitude=13.08&longitude=77.64&city=Yelahanka"
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(
            requested_locations,
            [
                (12.97, 77.59, "auto"),
                (13.08, 77.64, "auto"),
            ],
        )
        self.assertEqual(first.json["city"], "Indiranagar")
        self.assertEqual(second.json["city"], "Yelahanka")
        self.assertIn("not a monitoring-station", first.json["measurement_basis"])

    def test_current_aqi_keeps_bengaluru_as_the_missing_location_fallback(self):
        with (
            patch(
                "app.get_authenticated_preference_document",
                return_value={},
            ),
            patch("app.fetch_live_data", return_value=self.live_data()) as fetch,
        ):
            response = self.client.get("/api/current")

        self.assertEqual(response.status_code, 200)
        fetch.assert_called_once_with(12.9716, 77.5946, "Asia/Kolkata")
        self.assertEqual(response.json["city"], "Bengaluru")

    def test_current_aqi_defaults_to_the_saved_account_location(self):
        saved_location = {
            "name": "Indiranagar",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.984321,
            "longitude": 77.646789,
            "timezone": "Asia/Kolkata",
            "source": "manual",
        }
        with (
            patch(
                "app.get_authenticated_preference_document",
                return_value={"air_quality_location": saved_location},
            ),
            patch("app.fetch_live_data", return_value=self.live_data()) as fetch,
        ):
            response = self.client.get("/api/current")

        self.assertEqual(response.status_code, 200)
        fetch.assert_called_once_with(12.984321, 77.646789, "Asia/Kolkata")
        self.assertEqual(response.json["city"], "Indiranagar")

    def test_current_aqi_rejects_partial_or_out_of_range_coordinates(self):
        with patch("app.fetch_live_data") as fetch:
            partial = self.client.get("/api/current?latitude=12.97")
            invalid = self.client.get(
                "/api/current?latitude=91&longitude=77.59"
            )

        self.assertEqual(partial.status_code, 400)
        self.assertEqual(invalid.status_code, 400)
        fetch.assert_not_called()

    def test_route_endpoint_returns_real_osrm_geometry_and_alternatives(self):
        primary_geometry = [[77.59, 12.97], [77.61, 12.99], [77.64, 13.02]]
        alternative_geometry = [[77.59, 12.97], [77.62, 13.00], [77.64, 13.02]]
        upstream = MagicMock()
        upstream.json.return_value = {
            "code": "Ok",
            "routes": [
                {
                    "distance": 12000,
                    "duration": 1800,
                    "geometry": {"coordinates": primary_geometry},
                    "legs": [{
                        "steps": [
                            {"name": "Outer Ring Road"},
                            {"name": "Outer Ring Road"},
                            {"name": "100 Feet Road"},
                        ],
                    }],
                },
                {
                    "distance": 14500,
                    "duration": 2100,
                    "geometry": {"coordinates": alternative_geometry},
                    "legs": [{"steps": [{"name": "Old Airport Road"}]}],
                },
            ],
        }

        with patch("app.requests.get", return_value=upstream) as route_request:
            response = self.client.get(
                "/api/route?origin_latitude=12.97&origin_longitude=77.59"
                "&destination_latitude=13.02&destination_longitude=77.64"
            )

        self.assertEqual(response.status_code, 200)
        route_request.assert_called_once()
        self.assertIn("router.project-osrm.org/route/v1/driving/", route_request.call_args.args[0])
        self.assertEqual(
            route_request.call_args.kwargs["params"]["geometries"],
            "geojson",
        )
        self.assertEqual(route_request.call_args.kwargs["params"]["steps"], "true")
        self.assertEqual(response.json["data_source"], "OpenStreetMap via OSRM")
        self.assertEqual(
            [route["geometry"] for route in response.json["routes"]],
            [primary_geometry, alternative_geometry],
        )
        self.assertEqual(
            [route["duration_seconds"] for route in response.json["routes"]],
            [1800, 2100],
        )
        self.assertEqual(response.json["geometry"], primary_geometry)
        self.assertEqual(
            response.json["routes"][0]["road_names"],
            ["Outer Ring Road", "100 Feet Road"],
        )
        self.assertEqual(
            response.json["routes"][1]["road_names"],
            ["Old Airport Road"],
        )
        self.assertIn("not included", response.json["duration_basis"])

    def test_route_endpoint_rejects_malformed_provider_geometry(self):
        upstream = MagicMock()
        upstream.json.return_value = {
            "code": "Ok",
            "routes": [{
                "distance": 1000,
                "duration": 120,
                "geometry": {"coordinates": [[77.59, 12.97], [181, 12.98]]},
            }],
        }

        with patch("app.requests.get", return_value=upstream):
            response = self.client.get(
                "/api/route?origin_latitude=12.97&origin_longitude=77.59"
                "&destination_latitude=12.98&destination_longitude=77.60"
            )

        self.assertEqual(response.status_code, 502)
        self.assertIn("valid road geometry", response.json["error"])

    def test_reverse_geocoding_sends_only_rounded_coordinates(self):
        upstream = MagicMock()
        upstream.json.return_value = {
            "address": {
                "suburb": "Indiranagar",
                "state": "Karnataka",
                "country": "India",
            },
        }
        with patch("app.requests.get", return_value=upstream) as request:
            response = self.client.get(
                "/api/reverse-geocode?latitude=12.984&longitude=77.646"
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["location"]["name"], "Indiranagar")
        self.assertEqual(response.json["location"]["latitude"], 12.984)
        self.assertEqual(response.json["location"]["longitude"], 77.646)
        request.assert_called_once()
        self.assertEqual(
            request.call_args.kwargs["params"]["lat"],
            12.98,
        )
        self.assertEqual(
            request.call_args.kwargs["params"]["lon"],
            77.65,
        )

    def test_gps_coordinates_survive_reverse_geocoding_and_reach_aqi_provider(self):
        gps_latitude = 12.971234
        gps_longitude = 77.594567
        upstream = MagicMock()
        upstream.json.return_value = {
            "address": {
                "suburb": "Indiranagar",
                "city": "Bengaluru",
                "state": "Karnataka",
                "country": "India",
            },
        }
        requested = []

        def capture_location(latitude, longitude, timezone):
            requested.append((latitude, longitude, timezone))
            return self.live_data()

        with (
            patch("app.requests.get", return_value=upstream),
            patch("app.fetch_live_data", side_effect=capture_location),
        ):
            detected = self.client.get(
                f"/api/reverse-geocode?latitude={gps_latitude}&longitude={gps_longitude}"
            )
            aqi = self.client.get(
                f"/api/current?latitude={detected.json['location']['latitude']}"
                f"&longitude={detected.json['location']['longitude']}"
                "&timezone=auto&city=Indiranagar"
            )

        self.assertEqual(detected.status_code, 200)
        self.assertEqual(aqi.status_code, 200)
        self.assertEqual(
            requested,
            [(gps_latitude, gps_longitude, "auto")],
        )

    def test_kr_market_search_coordinates_reach_aqi_provider(self):
        geocoder = MagicMock()
        geocoder.json.return_value = {
            "features": [{
                "properties": {
                    "name": "KR Market",
                    "city": "Bengaluru",
                    "locality": "Kalassipalya",
                    "district": "Chamarajpet",
                    "state": "Karnataka",
                    "country": "India",
                    "type": "market",
                },
                "geometry": {
                    "coordinates": [77.5774463, 12.9635939],
                },
            }],
        }
        requested = []

        def capture_location(latitude, longitude, timezone):
            requested.append((latitude, longitude, timezone))
            return self.live_data()

        with (
            patch("app.requests.get", return_value=geocoder) as geocode_request,
            patch("app.fetch_live_data", side_effect=capture_location),
        ):
            search = self.client.get(
                "/api/search-city",
                query_string={
                    "name": "KR Market",
                    "latitude": 12.9716,
                    "longitude": 77.5946,
                },
            )
            place = search.json["cities"][0]
            aqi = self.client.get(
                f"/api/current?latitude={place['latitude']}"
                f"&longitude={place['longitude']}&timezone=auto"
                f"&city={place['name']}"
            )

        self.assertEqual(search.status_code, 200)
        self.assertEqual(place["name"], "KR Market")
        self.assertEqual(place["locality"], "Kalassipalya")
        self.assertEqual(place["district"], "Chamarajpet")
        self.assertEqual(aqi.status_code, 200)
        self.assertEqual(
            requested,
            [(12.963594, 77.577446, "auto")],
        )
        self.assertEqual(
            geocode_request.call_args.kwargs["headers"]["User-Agent"],
            "AIGuardAI/1.0 (https://github.com/Shivanishet/air-quality)",
        )
        self.assertEqual(
            geocode_request.call_args.kwargs["params"]["q"],
            "KR Market",
        )
        self.assertEqual(
            geocode_request.call_args.kwargs["params"]["lat"],
            12.9716,
        )
        self.assertEqual(
            geocode_request.call_args.kwargs["params"]["lon"],
            77.5946,
        )

    def test_place_search_reports_provider_failure_and_logs_status(self):
        response = MagicMock(status_code=403)
        provider_error = requests.exceptions.HTTPError(
            "provider rejected the request",
            response=response,
        )

        with patch("app.requests.get", side_effect=provider_error):
            with self.assertLogs(app.logger.name, level="WARNING") as captured:
                result = self.client.get("/api/search-city?name=Silk%20Board")

        self.assertEqual(result.status_code, 502)
        self.assertEqual(
            result.json["details"],
            "Photon geocoder returned HTTP 403.",
        )
        self.assertTrue(any("status=403" in line for line in captured.output))
        self.assertNotIn("provider rejected the request", result.get_data(as_text=True))

    def test_place_search_handles_empty_and_malformed_provider_results(self):
        empty_result = MagicMock()
        empty_result.json.return_value = {"features": []}
        malformed_result = MagicMock()
        malformed_result.json.return_value = {"unexpected": []}

        with patch(
            "app.requests.get",
            side_effect=[empty_result, malformed_result],
        ):
            no_matches = self.client.get(
                "/api/search-city?name=Definitely%20Not%20A%20Place"
            )
            invalid_payload = self.client.get(
                "/api/search-city?name=Malformed%20Provider%20Response"
            )

        self.assertEqual(no_matches.status_code, 200)
        self.assertEqual(no_matches.json["cities"], [])
        self.assertEqual(invalid_payload.status_code, 502)
        self.assertEqual(
            invalid_payload.json["error"],
            "Location search service returned an invalid response.",
        )

    def test_place_search_rejects_partial_or_invalid_search_coordinates(self):
        with patch("app.requests.get") as geocode_request:
            partial = self.client.get(
                "/api/search-city?name=Silk%20Board&latitude=12.97"
            )
            invalid = self.client.get(
                "/api/search-city?name=Silk%20Board"
                "&latitude=91&longitude=77.59"
            )

        self.assertEqual(partial.status_code, 400)
        self.assertEqual(invalid.status_code, 400)
        geocode_request.assert_not_called()

    def test_place_search_skips_malformed_provider_coordinates(self):
        geocoder = MagicMock()
        geocoder.json.return_value = {
            "features": [
                {
                    "properties": {"name": "Invalid place"},
                    "geometry": {"coordinates": ["unknown", None]},
                },
                {
                    "properties": {"name": "KR Market"},
                    "geometry": {"coordinates": [77.5774463, 12.9635939]},
                },
            ],
        }

        with patch("app.requests.get", return_value=geocoder):
            response = self.client.get("/api/search-city?name=KR%20Market")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [city["name"] for city in response.json["cities"]],
            ["KR Market"],
        )

    def test_smart_commute_reports_insufficient_forecast_honestly(self):
        route_response = MagicMock()
        route_response.json.return_value = {
            "code": "Ok",
            "routes": [{
                "distance": 12000,
                "duration": 1800,
                "geometry": {
                    "coordinates": [
                        [77.59, 12.97],
                        [77.61, 12.99],
                        [77.64, 13.02],
                    ],
                },
            }],
        }
        with (
            patch("app.load_personalization_preferences", return_value=({}, None)),
            patch("app.requests.get", return_value=route_response),
            patch("app.fetch_live_data", side_effect=RuntimeError("forecast unavailable")),
        ):
            response = self.client.post(
                "/api/commute/recommendation",
                json={
                    "origin": {"latitude": 12.97, "longitude": 77.59},
                    "destination": {"latitude": 13.02, "longitude": 77.64},
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json["recommendation_available"])
        self.assertIn("Insufficient forecast", response.json["data_availability"])
        self.assertIn("cannot", response.json["reason"].lower())

    def test_smart_commute_compares_forecasts_routes_and_saved_activity(self):
        route_response = MagicMock()
        route_response.json.return_value = {
            "code": "Ok",
            "routes": [
                {
                    "distance": 12000,
                    "duration": 1800,
                    "geometry": {
                        "coordinates": [
                            [77.59, 12.97],
                            [77.61, 12.99],
                            [77.64, 13.02],
                        ],
                    },
                    "legs": [{"steps": [{"name": "Outer Ring Road"}]}],
                },
                {
                    "distance": 14500,
                    "duration": 2100,
                    "geometry": {
                        "coordinates": [
                            [77.59, 12.97],
                            [77.62, 13.00],
                            [77.64, 13.02],
                        ],
                    },
                    "legs": [{"steps": [{"name": "Old Airport Road"}]}],
                },
            ],
        }
        now = pd.Timestamp.now(tz="Asia/Kolkata").tz_localize(None).floor("h")
        forecast_times = pd.date_range(now, periods=24, freq="h")
        tree = MagicMock()
        tree.predict.return_value = [50.0] * 24
        recent = pd.DataFrame()
        recent.attrs["timezone"] = "Asia/Kolkata"
        with (
            patch(
                "app.load_personalization_preferences",
                return_value=(
                    {
                        "health_profile": {
                            "commute_type": "cycling",
                            "commute_minutes": 45,
                            "health_conditions": {"respiratory": ["asthma"]},
                        },
                        "activity_preferences": {
                            "activity": "cycling",
                            "duration": 1,
                        },
                    },
                    None,
                ),
            ),
            patch("app.requests.get", return_value=route_response) as route_request,
            patch("app.fetch_live_data", return_value=recent) as fetch,
            patch(
                "app.create_features",
                return_value=(pd.DataFrame(index=range(24)), forecast_times),
            ),
            patch("app.model.predict", return_value=[50.0] * 24),
            patch("app.model.estimators_", [tree]),
        ):
            response = self.client.post(
                "/api/commute/recommendation",
                json={
                    "origin": {"latitude": 12.97, "longitude": 77.59},
                    "destination": {"latitude": 13.02, "longitude": 77.64},
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["recommendation_available"])
        self.assertEqual(response.json["activity_threshold_aqi"], 50)
        self.assertEqual(response.json["activity_considered"], "cycling")
        self.assertEqual(len(response.json["route_comparisons"]), 2)
        self.assertEqual(
            response.json["route_comparisons"][0]["geometry"],
            route_response.json.return_value["routes"][0]["geometry"]["coordinates"],
        )
        self.assertEqual(
            response.json["route_comparisons"][0]["road_names"],
            ["Outer Ring Road"],
        )
        self.assertEqual(
            len(response.json["route_comparisons"][0]["journey_conditions"]),
            3,
        )
        route_samples = response.json["route_aqi_samples"][0]["samples"]
        self.assertEqual(len(route_samples), 3)
        self.assertEqual(route_samples[0]["predicted_us_aqi"], 50.0)
        self.assertIn("not a street-level", route_samples[0]["measurement_basis"])
        self.assertEqual(
            route_samples[0]["data_source"],
            "AIGuard Extra Trees forecast with Open-Meteo inputs",
        )
        self.assertEqual(
            route_request.call_args.kwargs["params"]["steps"],
            "true",
        )
        self.assertEqual(len(response.json["journey_conditions"]), 3)
        self.assertEqual(fetch.call_count, 4)

    def test_smart_commute_returns_partial_route_samples_as_unavailable(self):
        route_response = MagicMock()
        route_response.json.return_value = {
            "code": "Ok",
            "routes": [{
                "distance": 12000,
                "duration": 1800,
                "geometry": {
                    "coordinates": [
                        [77.59, 12.97],
                        [77.61, 12.99],
                        [77.64, 13.02],
                    ],
                },
            }],
        }
        now = pd.Timestamp.now(tz="Asia/Kolkata").tz_localize(None).floor("h")
        forecast_times = pd.date_range(now, periods=24, freq="h")
        recent = pd.DataFrame()
        recent.attrs["timezone"] = "Asia/Kolkata"
        call_count = 0
        tree = MagicMock()
        tree.predict.return_value = [50.0] * 24

        def partial_forecast(*_args):
            nonlocal call_count
            call_count += 1
            if call_count == 3:
                raise RuntimeError("destination forecast unavailable")
            return recent

        with (
            patch("app.load_personalization_preferences", return_value=({}, None)),
            patch("app.requests.get", return_value=route_response),
            patch("app.fetch_live_data", side_effect=partial_forecast),
            patch(
                "app.create_features",
                return_value=(pd.DataFrame(index=range(24)), forecast_times),
            ),
            patch("app.model.predict", return_value=[50.0] * 24),
            patch("app.model.estimators_", [tree]),
        ):
            response = self.client.post(
                "/api/commute/recommendation",
                json={
                    "origin": {"latitude": 12.97, "longitude": 77.59},
                    "destination": {"latitude": 13.02, "longitude": 77.64},
                },
            )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json["recommendation_available"])
        samples = response.json["route_aqi_samples"][0]["samples"]
        self.assertEqual([sample["predicted_us_aqi"] for sample in samples], [50, 50, None])

    def test_trends_use_location_specific_archive_when_coordinates_are_provided(self):
        archive = self.live_data()
        requested_locations = []

        def capture_archive(latitude, longitude, timezone):
            requested_locations.append((latitude, longitude, timezone))
            return archive

        with patch(
            "app.fetch_historical_location_data",
            side_effect=capture_archive,
        ):
            first = self.client.get(
                "/api/trends?latitude=12.97&longitude=77.59&city=Indiranagar"
            )
            second = self.client.get(
                "/api/trends?latitude=13.08&longitude=77.64&city=Yelahanka"
            )

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(
            requested_locations,
            [
                (12.97, 77.59, "auto"),
                (13.08, 77.64, "auto"),
            ],
        )
        self.assertEqual(first.json["city"], "Indiranagar")
        self.assertEqual(second.json["city"], "Yelahanka")
        self.assertIn("up to 92 days", first.json["data_source"])

    def test_trends_use_saved_account_location_when_coordinates_are_missing(self):
        saved_location = {
            "name": "Mysuru",
            "admin1": "Karnataka",
            "country": "India",
            "latitude": 12.2958,
            "longitude": 76.6394,
            "timezone": "Asia/Kolkata",
            "source": "manual",
        }
        with (
            patch(
                "app.get_authenticated_preference_document",
                return_value={"air_quality_location": saved_location},
            ),
            patch(
                "app.fetch_historical_location_data",
                return_value=self.live_data(),
            ) as fetch,
        ):
            response = self.client.get("/api/trends")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json["city"], "Mysuru")
        fetch.assert_called_once_with(12.2958, 76.6394, "Asia/Kolkata")


if __name__ == "__main__":
    unittest.main()
