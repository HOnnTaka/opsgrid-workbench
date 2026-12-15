export interface RedirectToLoginOptions {
  newTab?: boolean;
  returnUrl?: string;
}

export const authClient = {
  session: {
    redirectToLogin: (options?: RedirectToLoginOptions): { error: Error | null } => {
      if (typeof window !== 'undefined') {
        const target = options?.returnUrl || window.location.href;
        if (options?.newTab) {
          window.open(target, '_blank', 'noopener');
        } else {
          window.location.assign(target);
        }
      }
      return { error: null };
    },
  },
};
