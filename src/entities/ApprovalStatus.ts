export enum ApprovalStatus 
{
    PENDING  = 'pending',
    APPROVED = 'approved',
    REJECTED = 'rejected'
}

/**
 * Converte um valor vindo da requisição para ApprovalStatus.
 * Aceita qualquer caixa ("APPROVED", "approved") e retorna undefined se o valor for inválido.
 */
export function parseApprovalStatus(value: unknown): ApprovalStatus | undefined
{
    const normalized = String(value).toLowerCase();
    return (Object.values(ApprovalStatus) as string[]).includes(normalized)
        ? normalized as ApprovalStatus
        : undefined;
}
