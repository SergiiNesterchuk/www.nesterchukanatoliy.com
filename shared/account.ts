/**
 * Особистий кабінет покупця: хто увійшов і які замовлення йому належать.
 */
import type { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { auth } from "@/auth";
import { UnauthorizedError, ValidationError } from "./errors";
import { errorResponse } from "./api-response";

export interface AccountUser {
  id: string;
  email: string;
}

/** Покупець із сесії (Google або посилання на email) або null. */
export async function getAccountUser(): Promise<AccountUser | null> {
  const session = await auth();
  const id = session?.user?.id;
  const email = session?.user?.email;
  if (!id || !email) return null;
  return { id, email };
}

/**
 * Замовлення покупця: прив'язані до акаунта, а також старі замовлення з тим самим email,
 * ще не прив'язані до жодного акаунта. Замовлення видаленого акаунта не показуються.
 */
export function ordersWhereForUser(user: AccountUser): Prisma.OrderWhereInput {
  return {
    OR: [
      { userId: user.id },
      {
        userId: null,
        accountUnlinkedAt: null,
        customerEmail: { equals: user.email, mode: "insensitive" },
      },
    ],
  };
}

/** Замовлення покупця за публічним або внутрішнім номером. */
export function orderByNumberWhere(user: AccountUser, orderNumber: string): Prisma.OrderWhereInput {
  return {
    AND: [
      ordersWhereForUser(user),
      { OR: [{ orderNumber }, { publicOrderNumber: orderNumber }] },
    ],
  };
}

/** Покупець із сесії або помилка 401 (для API кабінету). */
export async function requireAccountUser(): Promise<AccountUser> {
  const user = await getAccountUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

/** Перша зрозуміла помилка валідації форми кабінету (без технічних назв полів). */
export function firstIssueMessage(error: ZodError): string {
  return error.issues[0]?.message || "Перевірте дані";
}

/** Відповідь з помилкою для API кабінету: помилки форми — коротким текстом для покупця. */
export function accountErrorResponse(error: unknown) {
  if (error instanceof ZodError) return errorResponse(new ValidationError(firstIssueMessage(error)));
  return errorResponse(error);
}
