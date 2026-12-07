const INTRO_COMPLETED_KEY = "aiguard-intro-completed";

export function hasCompletedIntro() {
  return window.localStorage.getItem(INTRO_COMPLETED_KEY) === "true";
}

export function markIntroCompleted() {
  window.localStorage.setItem(INTRO_COMPLETED_KEY, "true");
}
