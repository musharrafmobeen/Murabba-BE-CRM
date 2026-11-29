import type { LocalizedMessage } from '../common/errors.js';

const L = (en: string, ar: string): LocalizedMessage => ({ en, ar });

/** Settings → Account Management catalog (FE chips + delete confirm). */
export function accountManagementCatalog(input: {
  isAdvertiser: boolean;
  phone: string;
}) {
  const role = input.isAdvertiser ? ('ADVERTISER' as const) : ('USER' as const);
  return {
    phone: input.phone,
    role,
    options: [
      {
        key: 'changeMobile' as const,
        label: L('Change Mobile Number', 'تغيير رقم الجوال'),
      },
      {
        key: 'deleteAccount' as const,
        label: L('Delete Account', 'حذف الحساب'),
      },
    ],
    changeMobile: {
      title: L('Change Mobile Number', 'تغيير رقم الجوال'),
      hint: L(
        'Enter your new number. We will send a one-time code to verify it.',
        'أدخل رقمك الجديد. سنرسل رمز تحقق لمرة واحدة لتأكيده.',
      ),
    },
    deleteWarning: {
      title: L('Delete Account', 'حذف الحساب'),
      body: L(
        'Are you sure you want to delete your account? This action cannot be undone.',
        'هل أنت متأكد أنك تريد حذف حسابك؟ لا يمكن التراجع عن هذا الإجراء.',
      ),
      retentionNotice: input.isAdvertiser
        ? L(
            'Your ads will be unpublished and your profile anonymized. Account recovery requires support.',
            'سيتم إلغاء نشر إعلاناتك وإخفاء هويتك. استعادة الحساب تتطلب دعم العملاء.',
          )
        : L(
            'Your profile will be anonymized and login blocked. Recovery requires support.',
            'سيتم إخفاء هويتك ومنع تسجيل الدخول. الاستعادة تتطلب دعم العملاء.',
          ),
      confirmLabel: L('Yes, Delete', 'نعم، احذف'),
      cancelLabel: L('Cancel', 'إلغاء'),
    },
    deleteSuccess: L(
      'Account deleted successfully',
      'تم حذف الحساب بنجاح',
    ),
  };
}
