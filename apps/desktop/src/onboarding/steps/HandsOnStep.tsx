/**
 * How hands-on — one page for the answers to "how much does Bobble do without
 * asking, and with what": the guidance level (tour + permission mode),
 * computer use (on/off + the apps it may drive), and the two app connectors —
 * Apple apps and Google Workspace — both off until switched on here (the user,
 * 2026-10-09: "these two can be offered along with computer use during
 * onboarding"). The page has to fit 1280×800, so the app grid is shorter than
 * it is on its own page.
 */
import { AppleAppsRow, GoogleWorkspaceRow } from '../../connectors/AppConnectorRows';
import { useOnboardingStore } from '../useOnboarding';
import { ComputerUseStep } from './ComputerUseStep';
import { ExperienceStep } from './ExperienceStep';

export function HandsOnStep() {
  const appleApps = useOnboardingStore((s) => s.appleApps);
  const setAppleApps = useOnboardingStore((s) => s.setAppleApps);
  const googleWorkspace = useOnboardingStore((s) => s.googleWorkspace);
  const setGoogleWorkspace = useOnboardingStore((s) => s.setGoogleWorkspace);
  return (
    <div className="flex flex-col gap-8" data-testid="onboarding-hands-on">
      <section className="flex flex-col gap-3">
        <h2 className="text-body font-medium text-text-primary">Before it acts</h2>
        <ExperienceStep />
      </section>
      <section>
        <ComputerUseStep gridMaxHeight="min(26vh, 240px)" />
      </section>
      <section className="flex flex-col gap-5" data-testid="onboarding-your-apps">
        <h2 className="text-body font-medium text-text-primary">Your apps</h2>
        <AppleAppsRow value={appleApps} onChange={setAppleApps} variant="onboarding" />
        <GoogleWorkspaceRow
          value={googleWorkspace}
          onChange={setGoogleWorkspace}
          apple={appleApps}
          onAppleChange={setAppleApps}
          variant="onboarding"
        />
      </section>
    </div>
  );
}
