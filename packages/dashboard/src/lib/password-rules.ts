export interface PasswordRules {
  length: boolean;
  lower: boolean;
  upper: boolean;
  number: boolean;
  symbol: boolean;
}

export const PASSWORD_RULE_LABELS: Record<keyof PasswordRules, string> = {
  length: 'at least 12 characters',
  lower: 'a lowercase letter',
  upper: 'an uppercase letter',
  number: 'a number',
  symbol: 'a symbol',
};

export function checkPasswordRules(value: string): PasswordRules {
  return {
    length: value.length >= 12 && value.length <= 128,
    lower: /[a-z]/.test(value),
    upper: /[A-Z]/.test(value),
    number: /\d/.test(value),
    symbol: /[^A-Za-z0-9]/.test(value),
  };
}

export function allRulesPass(rules: PasswordRules): boolean {
  return rules.length && rules.lower && rules.upper && rules.number && rules.symbol;
}
