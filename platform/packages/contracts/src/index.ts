import { z } from "zod";
export const Role = z.enum(["owner","admin","staff","read_only"]);
export type Role = z.infer<typeof Role>;
export const ROLE_RANK: Record<Role, number> = { read_only: 0, staff: 1, admin: 2, owner: 3 };
export const hasRole = (actual: Role, required: Role) => ROLE_RANK[actual] >= ROLE_RANK[required];
export const PilotVertical = z.enum(["home_services","lawyers","yoga_studios","dental_practices","other"]);
export type PilotVertical = z.infer<typeof PilotVertical>;
export const Timezone = z.string().min(1).refine((v)=>{try{Intl.DateTimeFormat(undefined,{timeZone:v});return true}catch{return false}},"Invalid IANA timezone");
export const CreateOrganization = z.object({ name: z.string().trim().min(2).max(120), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(2).max(63), vertical: PilotVertical.default("other"), timezone: Timezone.default("America/New_York") }).strict();
export type CreateOrganization = z.infer<typeof CreateOrganization>;
export const CreateLocation = z.object({ name: z.string().trim().min(1).max(120), timezone: Timezone.default("America/New_York"), address: z.string().trim().max(300).optional() }).strict();
export type CreateLocation = z.infer<typeof CreateLocation>;
export const InviteMember = z.object({ email: z.string().trim().toLowerCase().email(), role: Role.exclude(["owner"]).default("staff") }).strict();
export const AcceptInvitation = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export type AcceptInvitation = z.infer<typeof AcceptInvitation>;
export type InviteMember = z.infer<typeof InviteMember>;
export const UpdateMemberRole = z.object({ role: Role }).strict();
export interface AuthUser { uid: string; email?: string; emailVerified?: boolean; name?: string }
export interface Organization { id: string; name: string; slug: string; vertical: PilotVertical; timezone: string; role: Role; createdAt: string }
