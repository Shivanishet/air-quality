export function getEmailVerificationStatus(user) {
  if (!user) return "unknown";
  return user.email_verified === true ? "verified" : "unverified";
}

export function shouldShowEmailVerificationReminder(user) {
  return getEmailVerificationStatus(user) === "unverified";
}
