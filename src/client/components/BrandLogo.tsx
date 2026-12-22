export function BrandLogo({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <rect width="36" height="36" rx="10" fill="var(--brand)" />
      <path d="M13.5 11.2L25.2 18L13.5 24.8V11.2Z" fill="#FFFFFF" />
    </svg>
  );
}
