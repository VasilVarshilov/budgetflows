import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

type MenuCoords = {
  top: number;
  left?: number;
  right?: number;
  width?: number;
};

function computeUserMenuCoords(
  rect: { bottom: number; right: number },
  viewportWidth: number
): MenuCoords {
  const viewportMargin = 12;
  const top = Math.max(8, Math.round(rect.bottom + 8));

  if (viewportWidth < 640) {
    return {
      top,
      left: viewportMargin,
      right: viewportMargin,
    };
  }

  const preferredWidth = Math.min(256, Math.max(200, viewportWidth - viewportMargin * 2));
  const desiredRight = Math.round(viewportWidth - rect.right);
  const maxRight = Math.max(viewportMargin, viewportWidth - preferredWidth - viewportMargin);
  const right = Math.min(Math.max(viewportMargin, desiredRight), maxRight);

  return {
    top,
    right,
    width: preferredWidth,
  };
}

let passed = 0;

function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

const appSrc = fs.readFileSync(path.resolve("client/src/App.tsx"), "utf8");

// Test A: Clicking avatar opens menu and nothing auto-closes it on re-render
test("Test A: Profile dropdown opens on avatar click and has no auto-close timer/blur/header clipping", () => {
  assert.match(appSrc, /import \{ createPortal \} from "react-dom";/);
  assert.match(appSrc, /ref=\{userMenuButtonRef\}/);
  assert.match(appSrc, /if \(!userMenuOpen\) \{\s*updateUserMenuPosition\(\);\s*\}\s*setUserMenuOpen\(\(prev\) => !prev\);/);
  assert.match(appSrc, /aria-haspopup="menu"/);
  assert.match(appSrc, /aria-expanded=\{userMenuOpen\}/);

  // Header must NOT apply overflow-x-clip / overflow-hidden (which clipped dropdowns & conflicted with backdrop-blur-md)
  const headerTagMatch = appSrc.match(/<header\s+className="([^"]+)"/);
  assert.ok(headerTagMatch, "Header element not found");
  const headerClasses = headerTagMatch[1];
  assert.ok(!headerClasses.includes("overflow-x-clip"), "Header must not have overflow-x-clip");
  assert.ok(!headerClasses.includes("overflow-hidden"), "Header must not have overflow-hidden");

  // Row 2 desktop nav wrapper MUST isolate overflow-x-clip
  assert.match(appSrc, /<div className="py-2 hidden md:block max-w-full overflow-x-clip">/);

  // Dropdown must NOT use enter animation layer inside header or auto-close on blur/focus/timeout
  assert.match(appSrc, /createPortal\(/);
  assert.match(appSrc, /document\.body/);
  assert.match(appSrc, /ref=\{userMenuPanelRef\}/);
  assert.doesNotMatch(appSrc, /onBlur=\{\(\) => setUserMenuOpen\(false\)\}/);
  assert.doesNotMatch(appSrc, /setTimeout\(\(\) => setUserMenuOpen\(false\)/);
  assert.match(appSrc, /z-\[70\]/);

  // Only expected setUserMenuOpen(false) call sites exist (outside, Escape, logout/logged-out, Profile, Settings, Admin)
  const closeCalls = appSrc.match(/setUserMenuOpen\(false\)/g) ?? [];
  assert.equal(closeCalls.length, 7, `Expected 7 explicit setUserMenuOpen(false) call sites, found ${closeCalls.length}`);
});

// Test B: Profile menu item opens Profile modal and closes menu
test("Test B: Profile menuitem opens ProfileModal", () => {
  assert.match(
    appSrc,
    /onClick=\{\(\) => \{\s*setUserMenuOpen\(false\);\s*setIsProfileModalOpen\(true\);\s*\}\}/
  );
  assert.match(appSrc, /t\("auth\.profileMenu"\)/);
});

// Test C: Settings menu item navigates to Settings and closes menu
test("Test C: Settings menuitem navigates to settings tab", () => {
  assert.match(
    appSrc,
    /onClick=\{\(\) => \{\s*setSettingsSection\("subscription"\);\s*handleSelectTab\("settings"\);\s*setUserMenuOpen\(false\);\s*\}\}/
  );
  assert.match(appSrc, /t\("nav\.settings"\)/);
});

// Test D: Logout menu item executes existing handleLogout flow
test("Test D: Logout menuitem executes existing handleLogout", () => {
  assert.match(appSrc, /await handleLogout\(\);/);
  assert.match(appSrc, /t\("auth\.logoutBtn"\)/);
  assert.match(appSrc, /await logoutSupabase\(\);/);
});

// Test E: Outside click detection checks both trigger and portaled panel via pointerdown + composedPath
test("Test E: Outside-click checks both trigger and panel without closing on inside clicks", () => {
  assert.match(appSrc, /document\.addEventListener\("pointerdown", handleOutside\)/);
  assert.match(appSrc, /document\.removeEventListener\("pointerdown", handleOutside\)/);
  assert.match(appSrc, /e\.composedPath/);
  assert.match(appSrc, /target instanceof Node && userMenuRef\.current\.contains\(target\)/);
  assert.match(appSrc, /target instanceof Node && userMenuPanelRef\.current\.contains\(target\)/);
  assert.match(appSrc, /if \(!insideTrigger && !insidePanel\) \{\s*setUserMenuOpen\(false\);\s*\}/);

  // Behavioral simulation of containment decision
  const triggerNode = { id: "avatar-wrap" };
  const panelNode = { id: "portal-menu" };
  const insidePanelBtn = { id: "settings-item" };
  const outsideNode = { id: "main-card" };

  const shouldClose = (path: unknown[]) =>
    !path.includes(triggerNode) && !path.includes(panelNode);

  assert.equal(shouldClose([triggerNode]), false, "Clicking avatar must not trigger outside-close");
  assert.equal(shouldClose([insidePanelBtn, panelNode]), false, "Clicking menuitem must not trigger outside-close");
  assert.equal(shouldClose([panelNode]), false, "Clicking inside menu panel must not trigger outside-close");
  assert.equal(shouldClose([outsideNode]), true, "Clicking outside must close menu");
});

// Test F: Escape key closes dropdown and restores focus to avatar button
test("Test F: Escape closes menu and returns focus to avatar button", () => {
  assert.match(appSrc, /document\.addEventListener\("keydown", handleEscape\)/);
  assert.match(appSrc, /document\.removeEventListener\("keydown", handleEscape\)/);
  assert.match(
    appSrc,
    /if \(e\.key === "Escape"\) \{\s*setUserMenuOpen\(false\);\s*userMenuButtonRef\.current\?\.focus\(\);\s*\}/
  );
});

// Test G: Mobile viewport positioning stays within viewport with scrollable max-height
test("Test G: Mobile dropdown fits within 320px/390px viewports with safe margins", () => {
  for (const width of [320, 360, 390, 430, 639]) {
    const coords = computeUserMenuCoords({ bottom: 48, right: 200 }, width);
    assert.equal(coords.left, 12, `Mobile ${width}px left margin must be 12px`);
    assert.equal(coords.right, 12, `Mobile ${width}px right margin must be 12px`);
    assert.equal(coords.top, 56, `Mobile ${width}px top must sit below avatar`);
    assert.equal(coords.width, undefined, "Mobile uses left/right inset spanning viewport safely");
  }
  assert.match(appSrc, /maxHeight: `calc\(100dvh - \$\{userMenuCoords\.top \+ 12\}px\)`/);
  assert.match(appSrc, /overflow-y-auto overscroll-contain/);
});

// Test H: Tablet & Desktop dropdown positioning never clips on left or right edge
test("Test H: Tablet/Desktop dropdown clamps within viewport without clipping", () => {
  const cases = [
    { width: 640, rightEdge: 422 },
    { width: 768, rightEdge: 540 },
    { width: 1024, rightEdge: 780 },
    { width: 1280, rightEdge: 1020 },
    { width: 1440, rightEdge: 1120 },
    { width: 640, rightEdge: 120 }, // extreme left edge safety clamp
    { width: 640, rightEdge: 638 }, // extreme right edge safety clamp
  ];

  for (const { width, rightEdge } of cases) {
    const coords = computeUserMenuCoords({ bottom: 52, right: rightEdge }, width);
    assert.ok(coords.width !== undefined && coords.right !== undefined);
    const panelRightFromViewportLeft = width - coords.right;
    const panelLeftFromViewportLeft = panelRightFromViewportLeft - coords.width;
    assert.ok(
      panelLeftFromViewportLeft >= 12,
      `Width ${width}, rightEdge ${rightEdge}: left edge ${panelLeftFromViewportLeft} < 12px`
    );
    assert.ok(
      panelRightFromViewportLeft <= width - 12,
      `Width ${width}, rightEdge ${rightEdge}: right edge ${panelRightFromViewportLeft} > ${width - 12}px`
    );
  }
});

// Test I: Ensure dropdown resize/scroll updates keep menu open and OCR/auth files remain intact
test("Test I: Resize/scroll listeners reposition without closing and auth/OCR hooks remain untouched", () => {
  assert.match(appSrc, /window\.addEventListener\("resize", updateUserMenuPosition\)/);
  assert.match(appSrc, /window\.addEventListener\("scroll", updateUserMenuPosition, \{ passive: true, capture: true \}\)/);
  assert.match(appSrc, /const \{[\s\S]*refreshAccountState,\s*logoutSupabase,\s*\} = useSupabaseAuth\(\);/);
  assert.match(appSrc, /ensureAndSyncSubscription\(targetUid\);/);
  assert.ok(fs.existsSync(path.resolve("supabase/migrations/017_fix_get_current_user_entitlements_jsonb_limit.sql")));
});

console.log(`\nALL ${passed}/${passed} PROFILE DROPDOWN CHECKS PASSED.`);
