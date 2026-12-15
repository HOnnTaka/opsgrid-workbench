import { Link } from 'react-router-dom';
import { useLocale } from '@/i18n';

export function NotFoundRender() {
  const { t } = useLocale();
  return (
    <div
      style={{
        minHeight: '70vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '12px',
        padding: '32px',
        color: 'var(--foreground, #0f172a)',
        textAlign: 'center',
      }}
    >
      <div
        style={{
          fontSize: '42px',
          fontWeight: 700,
          letterSpacing: '-0.02em',
          color: 'var(--primary, #2563eb)',
        }}
      >
        404
      </div>
      <div style={{ fontSize: '16px', fontWeight: 600 }}>{t('页面未找到', 'Page Not Found')}</div>
      <p style={{ fontSize: '13px', color: 'var(--muted-foreground, #64748b)', margin: 0 }}>
        {t('当前访问的路径不存在或已迁移，请返回工作台首页继续操作。', 'The requested page does not exist or has been moved. Return to the workbench home.')}
      </p>
      <Link
        to="/"
        style={{
          marginTop: '8px',
          padding: '8px 16px',
          borderRadius: 'var(--radius-sm, 6px)',
          background: 'var(--primary, #2563eb)',
          color: 'var(--primary-foreground, #ffffff)',
          fontSize: '13px',
          fontWeight: 600,
          textDecoration: 'none',
        }}
      >
        {t('返回库存工作台', 'Back to Inventory Workbench')}
      </Link>
    </div>
  );
}
