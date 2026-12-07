import { useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/useAuth";
import {
  getLegacyMigrationState,
  migrateLegacyPreferences as migrateLegacyPreferencesRequest,
} from "../services/api";
import {
  LEGACY_PREFERENCE_KEYS,
  migrateLegacyPreferences,
  readLegacyPreferenceValues,
} from "../services/legacyPreferencesMigration";

const LEGACY_LABELS = {
  [LEGACY_PREFERENCE_KEYS.healthProfile]: "Health profile",
  [LEGACY_PREFERENCE_KEYS.activityPreferences]: "Activity preferences",
  [LEGACY_PREFERENCE_KEYS.alertHistory]: "Pollution alert history",
  [LEGACY_PREFERENCE_KEYS.historySignature]:
    "Pollution alert history deduplication",
  [LEGACY_PREFERENCE_KEYS.notificationSignature]:
    "Browser alert deduplication",
};

function scanLocalStorage() {
  try {
    return {
      keys: Object.keys(readLegacyPreferenceValues(window.localStorage)),
      error: "",
    };
  } catch {
    return {
      keys: [],
      error: "Browser storage is unavailable; saved data was not changed.",
    };
  }
}

function LegacyPreferencesMigration() {
  const { user } = useAuth();
  const accountId = user?.id || null;
  const currentAccountId = useRef(accountId);
  useEffect(() => {
    currentAccountId.current = accountId;
  }, [accountId]);
  const [storageInfo, setStorageInfo] = useState(scanLocalStorage);
  const [migration, setMigration] = useState(null);
  const [dismissedAccountId, setDismissedAccountId] = useState(null);
  const [migrating, setMigrating] = useState(false);

  const refreshStorageInfo = () => setStorageInfo(scanLocalStorage());

  const handleMigrate = async () => {
    if (!accountId) return;
    setMigrating(true);
    setMigration(null);
    try {
      const result = await migrateLegacyPreferences({
        accountId,
        getCurrentAccountId: () => currentAccountId.current,
        storage: window.localStorage,
        postMigration: migrateLegacyPreferencesRequest,
        getState: getLegacyMigrationState,
      });
      setMigration({ accountId, ...result });
      refreshStorageInfo();
    } catch {
      setMigration({
        accountId,
        error:
          "Migration could not be verified. Your original browser values were kept.",
      });
      refreshStorageInfo();
    } finally {
      setMigrating(false);
    }
  };

  if (!accountId) return null;

  const currentMigration =
    migration?.accountId === accountId ? migration : null;
  const currentDismissed = dismissedAccountId === accountId;
  const pendingKeys = storageInfo.keys;

  if (currentDismissed && !currentMigration) return null;
  if (pendingKeys.length === 0 && !currentMigration && !storageInfo.error) {
    return null;
  }

  return (
    <aside className="legacy-preferences-migration">
      {pendingKeys.length > 0 && (
        <>
          <h2>Legacy Browser Preferences Found</h2>
          <p>
            These saved values are not linked to an account. Migrate them to
            the currently signed-in account, {user.name}, only if they belong
            to you. Values are removed from this browser only after MongoDB
            read-back verification succeeds.
          </p>
          <ul>
            {pendingKeys.map((key) => (
              <li key={key}>{LEGACY_LABELS[key]}</li>
            ))}
          </ul>
          <div className="legacy-preferences-actions">
            <button
              type="button"
              onClick={handleMigrate}
              disabled={migrating}
            >
              {migrating ? "Migrating and verifying..." : "Migrate to this account"}
            </button>
            <button
              type="button"
              onClick={() => setDismissedAccountId(accountId)}
              disabled={migrating}
            >
              Not now
            </button>
          </div>
        </>
      )}

      {storageInfo.error && <p role="alert">{storageInfo.error}</p>}
      {currentMigration?.error && (
        <p role="alert">{currentMigration.error}</p>
      )}
      {currentMigration?.invalidKeys?.length > 0 && (
        <p role="alert">
          Some saved values were invalid and were kept in this browser.
        </p>
      )}
      {currentMigration?.remainingKeys?.length > 0 &&
        !currentMigration.error &&
        currentMigration.invalidKeys?.length === 0 && (
          <p role="status">
            Some values conflict with existing account data or could not be
            verified. The original values remain available for retry.
          </p>
        )}
      {currentMigration?.verifiedKeys?.length > 0 &&
        currentMigration.remainingKeys.length === 0 && (
          <p role="status">
            Saved browser preferences were verified for this account and
            removed from this browser.
          </p>
        )}
    </aside>
  );
}

export default LegacyPreferencesMigration;
