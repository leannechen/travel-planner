import { useEffect, useRef, useState } from "react";
import { useAuth } from "./auth/AuthProvider";
import { LOGGED_OUT_PARAM } from "./auth/authClient";
import { useT } from "./i18n/preferences";
import { Landing } from "./landing/Landing";
import { InvitePage } from "./sharing/InvitePage";
import { SharedTripPage, sharedTokenOf } from "./sharing/SharedTripPage";
import { isLandingLocation, openTrip, rememberTripId } from "./trips/currentTrip";
import { Workspace } from "./trips/Workspace";

const INVITE_PARAM = "invite";

function leaveInvitation() {
  const url = new URL(window.location.href);
  url.searchParams.delete(INVITE_PARAM);
  window.history.replaceState(null, "", url);
}

// The address Auth0 sends the browser back to; it is replaced by the page the login came from.
function isLoginCallback() {
  const params = new URLSearchParams(window.location.search);
  return params.has("code") && params.has("state");
}

// The root address is the Landing page; a Trip, an invitation, a share link and the login page's
// answer have addresses of their own. Decided when the page opens and when the user goes Back or
// Forward, not on every render: the workspace may leave the root address in place when no Trip is open.
export function App() {
  const t = useT();
  const [landing, setLanding] = useState(isLandingLocation);
  // The toast of the Landing page after Log out; not shown again when the user comes back to the page.
  const [loggedOut, setLoggedOut] = useState(() => new URLSearchParams(window.location.search).has(LOGGED_OUT_PARAM));
  useEffect(() => {
    const onPop = () => setLanding(isLandingLocation());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const auth = useAuth();
  // Back from the login page the address only becomes the page the login started from once the
  // session is known, so the page is decided again then (a login from the Landing page returns to it).
  const loginAnswered = useRef(isLoginCallback());
  useEffect(() => {
    if (!loginAnswered.current || auth.status === "loading") return;
    loginAnswered.current = false;
    setLanding(isLandingLocation());
  }, [auth.status]);
  // An invitation link is open until it was accepted or the user goes to their own Trips. Not read
  // while the login redirect is being finished: the address only becomes the invitation link after.
  const [leftInvite, setLeftInvite] = useState(false);
  const invite = leftInvite ? null : new URLSearchParams(window.location.search).get(INVITE_PARAM);
  const [joined, setJoined] = useState<string | undefined>();
  if (landing) {
    return (
      <Landing
        loggedOut={loggedOut}
        onOpenTrip={(tripId) => {
          openTrip(tripId);
          setLoggedOut(false);
          setLanding(false);
        }}
      />
    );
  }
  if (auth.status === "loading" && isLoginCallback()) return null;
  const shared = sharedTokenOf(window.location.pathname);
  if (shared) return <SharedTripPage token={shared} />;
  if (invite) {
    return (
      <InvitePage
        token={invite}
        onLeave={() => {
          leaveInvitation();
          setLeftInvite(true);
        }}
        onJoined={({ tripId, tripTitle }) => {
          rememberTripId(tripId);
          leaveInvitation();
          setJoined(t("invite.joined", { trip: tripTitle }));
          setLeftInvite(true);
        }}
      />
    );
  }
  return <Workspace joinedMessage={joined} />;
}
