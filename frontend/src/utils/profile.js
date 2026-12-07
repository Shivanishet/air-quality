export function getAgeGroup(exactAge) {
  if (!Number.isInteger(exactAge) || exactAge < 1 || exactAge > 120) {
    return null;
  }

  if (exactAge < 18) return "under_18";
  if (exactAge <= 60) return "18_60";
  return "above_60";
}
