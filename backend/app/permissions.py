"""Who may do what. This is the only place that links roles to permissions."""

from typing import Literal, get_args

Role = Literal["pilgrim", "volunteer", "medical", "control", "admin"]
Permission = Literal[
    "cases.view",  # search open lost and found reports and see their photos
    "cases.review",  # confirm matches, close reports, see contact details
    "footage.use",  # analyse uploads and run cameras
    "alerts.view",
    "alerts.manage",
    "zones.manage",
    "sos.view",
    "sos.manage",  # accept, dispatch and close SOS requests
    "camps.manage",
    "calls.answer",  # take emergency video calls
    "incidents.work",  # take reported problems and update the ones assigned to you
    "incidents.manage",  # verify, assign and dismiss any reported problem
    "announcements.manage",
    "overview.view",  # figures for the whole event
    "exports.create",
    "users.manage",
    "audit.view",
    "system.view",
]
ROLES: tuple[Role, ...] = get_args(Role)
PERMISSIONS: tuple[Permission, ...] = get_args(Permission)

_VOLUNTEER = {"cases.view", "incidents.work"}
_MEDICAL = {"sos.view", "sos.manage", "camps.manage", "calls.answer", "alerts.view", "incidents.work"}
_CONTROL = {
    "cases.view", "cases.review", "footage.use", "alerts.view", "alerts.manage", "zones.manage", "sos.view",
    "incidents.work", "incidents.manage", "announcements.manage", "overview.view",
}
ROLE_PERMISSIONS: dict[Role, frozenset[Permission]] = {
    "pilgrim": frozenset(),
    "volunteer": frozenset(_VOLUNTEER),
    "medical": frozenset(_MEDICAL),
    "control": frozenset(_CONTROL),
    "admin": frozenset(PERMISSIONS),
}
STAFF: tuple[Role, ...] = tuple(role for role in ROLES if ROLE_PERMISSIONS[role])


def allows(role: str, permission: Permission) -> bool:
    return permission in ROLE_PERMISSIONS.get(role, frozenset())


def roles_with(permission: Permission) -> list[Role]:
    return [role for role in ROLES if permission in ROLE_PERMISSIONS[role]]
