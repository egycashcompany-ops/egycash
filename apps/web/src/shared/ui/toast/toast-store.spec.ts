// WHY THIS EXISTS. The grant dialog showed the same escalation refusal TWICE — two identical red
// boxes, one above the other, reading as two separate failures of two separate things.
//
// One refusal can reach this store more than once for reasons the raiser cannot see from where it
// stands: a second press while the first request is still in flight, a retried mutation, two
// components reacting to the same rejection. The store appended unconditionally and an error
// lingers eight seconds, so every repeat inside that window stacked another copy.
//
// The rule these cases pin: while a toast a reader could not tell apart is still on screen, a
// repeat refreshes THAT toast instead of adding another — and anything that differs by a word is a
// different message and still stacks.
//
// The store keeps its contents private (`useToasts` is the only reader, and it is a hook), so these
// cases work in the currency the store itself returns: every raise hands back an id, and the whole
// identity rule is "the same id back, or a new one".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissToast, toast } from './toast-store';

/** Raised ids, so each case can leave the store as it found it — module state outlives a test. */
let raised: string[] = [];

const err = (title: string, description?: string): string => {
  const id = toast.error(title, description);
  raised.push(id);
  return id;
};

const ok = (title: string): string => {
  const id = toast.success(title);
  raised.push(id);
  return id;
};

beforeEach(() => {
  vi.useFakeTimers();
  raised = [];
});

afterEach(() => {
  for (const id of raised) dismissToast(id);
  vi.useRealTimers();
});

describe('an identical toast raised twice', () => {
  it('comes back as the SAME toast, not a second one', () => {
    const first = err('لا يمكنك إسناد صلاحيات لا تملكها: حذف مستخدم');
    expect(err('لا يمكنك إسناد صلاحيات لا تملكها: حذف مستخدم')).toBe(first);
  });

  it('starts its life again, so a repeat is never about to vanish', () => {
    const first = err('تعذّر فتح كشف الدفعة.');
    vi.advanceTimersByTime(7_000); // a second short of the eight an error lives
    expect(err('تعذّر فتح كشف الدفعة.')).toBe(first);

    // On the original timer it would have gone at eight seconds. It has not.
    vi.advanceTimersByTime(2_000);
    expect(err('تعذّر فتح كشف الدفعة.')).toBe(first);

    // Once a refreshed life does run out it goes, and the next raise is a new toast.
    vi.advanceTimersByTime(9_000);
    expect(err('تعذّر فتح كشف الدفعة.')).not.toBe(first);
  });

  it('is a new toast again once the first was dismissed', () => {
    const first = err('تعذّر تحميل حزمة التصدير.');
    dismissToast(first);
    expect(err('تعذّر تحميل حزمة التصدير.')).not.toBe(first);
  });
});

describe('what still stacks, because a reader can tell it apart', () => {
  it('a different message', () => {
    expect(err('تعذّر حفظ الملف.')).not.toBe(err('تعذّر قراءة الملف.'));
  });

  it('the same words at a different severity', () => {
    expect(ok('تم حفظ الدفعة.')).not.toBe(err('تم حفظ الدفعة.'));
  });

  it('the same title with a different description', () => {
    const first = err('تعذّر إنشاء الحزمة.', 'الدفعة الأولى');
    expect(err('تعذّر إنشاء الحزمة.', 'الدفعة الثانية')).not.toBe(first);
    expect(err('تعذّر إنشاء الحزمة.', 'الدفعة الأولى')).toBe(first);
  });

  it('a description against none', () => {
    const bare = err('تعذّر إرسال الدفعة.');
    expect(err('تعذّر إرسال الدفعة.', 'الدفعة الأولى')).not.toBe(bare);
  });
});
