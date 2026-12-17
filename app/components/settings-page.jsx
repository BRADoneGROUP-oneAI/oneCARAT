export function SettingsPage({ heading, children }) {
  return (
    <s-page heading={heading}>
      <s-link slot="breadcrumb-actions" href="/app/settings">
        Settings
      </s-link>
      {children}
    </s-page>
  );
}

export const SAVED = {
  ok: true,
  toast: "Saved. It applies at the next price update.",
};
