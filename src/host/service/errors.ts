/**
 * Stable service error prefixes shared by Remote methods and runtime hooks.
 */
/**
 * Human-readable service failure with a stable code prefix.
 */
const SERVICE_ERROR_DESCRIPTION: Readonly<Record<string, string>> = {
  owner_required: 'Loom operations require the workspace owner',
  loom_disposed: 'the Loom host has been disposed; reload the panel',
  missing_project: 'the requested project does not exist',
  missing_version: 'the requested version does not exist',
  missing_workspace: 'the requested workspace does not exist',
  workspace_mismatch: 'the workspace does not belong to this version or Lock',
  invalid_workspace_path: 'the workspace path is invalid',
  workspace_cleaned: 'the workspace has already been cleaned',
  workspace_not_prepared: 'the workspace preparation is not ready',
  workspace_changes: 'the workspace has uncommitted changes',
  stale_owner: 'the execution owner token is stale',
  detached_head: 'the directory is on a detached HEAD; choose a branch',
  workspace_incomplete: 'the workspace does not map every repository this task needs',
  version_lagging: 'the version Lock does not include every repository this task needs',
  extension_binding_required: 'the Session is not trusted for the requested Task',
  extension_input_invalid: 'the extension call payload is not valid JSON',
  extension_call_failed: 'the extension call was refused',
  devflow_preset_invalid: 'the dev-flow preset declaration is invalid',
  devflow_preset_missing: 'the dev-flow preset is not declared in this profile',
  devflow_preset_readonly: 'persona editing needs the profile config editor',
  devflow_persona_invalid: 'the persona text is invalid',
  devflow_revision_conflict: 'the dev-flow preset changed since this page loaded',
  devflow_preset_failed: 'the dev-flow preset write failed',
  stage_playbook_invalid: 'the stage playbook is invalid',
  stage_playbook_missing: 'the stage playbook is not registered',
  stage_playbook_revision_conflict: 'the stage playbook changed since this page loaded',
  stage_playbook_failed: 'the stage playbook write failed',
  dev_profile_invalid: 'the development profile is invalid',
  dev_profile_missing: 'the development profile does not exist',
  dev_profile_revision_conflict: 'the development profile changed since this page loaded',
  dev_profile_in_use: 'the development profile is still bound to a project',
  dev_profile_readonly: 'the shipped development profile is read-only',
  dev_profile_conflict: 'the project development policy has unresolved conflicts',
  dev_profile_failed: 'the development profile write failed',
}
export function serviceError(code: string, detail?: string): Error {
  const description = SERVICE_ERROR_DESCRIPTION[code] ?? 'the Loom operation failed'
  return new Error(`${code}: ${description}${detail === undefined || detail === '' ? '' : ` (${detail})`}`)
}

