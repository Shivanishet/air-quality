import assert from "node:assert/strict";
import test from "node:test";
import {
  getEmailVerificationStatus,
  shouldShowEmailVerificationReminder,
} from "./emailVerification.js";

test("verification status distinguishes a signed-out user", () => {
  assert.equal(getEmailVerificationStatus(null), "unknown");
  assert.equal(shouldShowEmailVerificationReminder(null), false);
});

test("unverified and legacy users see the dashboard reminder", () => {
  assert.equal(getEmailVerificationStatus({ email_verified: false }), "unverified");
  assert.equal(getEmailVerificationStatus({}), "unverified");
  assert.equal(shouldShowEmailVerificationReminder({ email_verified: false }), true);
  assert.equal(shouldShowEmailVerificationReminder({}), true);
});

test("verified users do not see the dashboard reminder", () => {
  const user = { email_verified: true };

  assert.equal(getEmailVerificationStatus(user), "verified");
  assert.equal(shouldShowEmailVerificationReminder(user), false);
});
