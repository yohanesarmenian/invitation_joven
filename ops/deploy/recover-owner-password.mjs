// Operator-only entry point for the compiled production image. The password is read from the
// terminal without echo (or piped stdin), never from env or argv. See docs/ADMIN-OWNER-RECOVERY.md.
try {
  const { readOperatorSecret, recoverPrimaryOwnerPassword } =
    await import("../../apps/api/dist/auth/recover-owner-password.js");
  const result = await recoverPrimaryOwnerPassword({
    password: await readOperatorSecret(
      "Temporary password for the primary owner: ",
    ),
  });
  if (result.recovered) {
    console.log(
      "Primary owner password replaced; sessions ended; change required at next login.",
    );
  } else {
    console.error("Recovery refused: no primary owner.");
    process.exitCode = 1;
  }
} catch {
  console.error("Owner recovery failed; credentials and diagnostics omitted.");
  process.exitCode = 1;
}
