/** Office accounts: only the owner links, unlinks or moves their employee file. */
export const isOfficeRole = (role: string) => role === "OWNER" || role === "MANAGER" || role === "ACCOUNTANT";
