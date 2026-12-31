# Assignment permissions

Studio requires the authenticated owner, tenant membership or platform authority, chat access, agent write access and the existing Studio request header for mutations. A project API key cannot list an owner's assignments. Folders, conversations and repositories are scoped. Temporary chat cannot create an assignment. Managed specialist settings and disabled routing tools constrain eligible operations. Strict or semantically gated specialist work stays in its interactive workspace.

| Level | Effective behavior |
| --- | --- |
| 0 | Conversation only. No dispatch. |
| 1 | Prepare a plan and wait for explicit approval before running. |
| 2 | Run authorized low-risk operations. Review consequential actions. |
| 3 | Run supported plans and bounded recovery autonomously. Required approvals still apply. |
| 4 | Explicit scheduling or overnight execution with the same action checks. |

Personal, project, task and tool limits intersect. `limits` maps tool names to levels. Zero disables the named tool. Higher levels do not change role permissions. Public research can send only the explicit query after approval. The private test outbox can record an approved report on the same server. There is no general email, financial, deployment, publishing, account modification or deletion executor.

Approval records contain the scope, input, purpose, target, expected effect, fingerprint, expiry, actor and decision. Review the exact action in Task Center. Approval is checked again on the server. Changing the plan invalidates the grant. Decline or revoke before dispatch. A completed destination write cannot be retracted by cancelling its acknowledgement.

## Desktop and VS Code

Use builds that contain the updated shared client. Connect to your own published VS Code-enabled project and select Review access. Work only in a trusted folder.

1. For an active task choose **Link client**. Enter `/assignment status TASK.CODE` in the connected client. Replace status with pause, resume or cancel. This private ten-minute capability is scoped to one assignment and cannot approve, read files or download reports. Choose **Revoke link** to remove it.
2. For an inventory step waiting on this client choose **Pair folder**. Enter `/pair TASK.CODE`. Verify the displayed server and names before sharing. Only the displayed names of top-level entries are submitted. Contents, directories below the selected root, hidden names and symlinks are excluded. Up to 200 names are supported.
3. An absent or disconnected client supplies no evidence. A one-time inventory code can be reissued, expires after ten minutes and is consumed on success. The server treats the listing as user-provided evidence. It cannot prove that a client reported every file.

Never paste codes into ordinary conversations or share them with other people. No unattended full-PC access is introduced.
