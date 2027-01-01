'use strict';
const messages = {
  "DRIVER_CALL_AVAILABLE": [
    "มีงานใหม่",
    "เปิดดูรายละเอียดก่อนรับงาน",
    "신규콜 도착",
    "운행 정보를 확인하고 수락하세요."
  ],
  "DRIVER_URGENT_CALL_NEW": [
    "มีงานด่วน",
    "โปรดแจ้งเวลาที่ไปถึงได้เร็วที่สุด",
    "긴급콜 도착",
    "가장 빠른 도착 시간을 알려주세요."
  ],
  "DRIVER_ASSIGNED": [
    "ได้รับงานแล้ว",
    "เปิดดูเวลาและจุดรับผู้โดยสาร",
    "배차 완료",
    "픽업 시간과 장소를 확인하세요."
  ],
  "DRIVER_REASSIGNED": [
    "มีการเปลี่ยนคนขับ",
    "โปรดตรวจสอบงานของฉัน",
    "기사 재배정",
    "내 운행 목록을 확인하세요."
  ],
  "ADMIN_RELEASED": [
    "ผู้ดูแลยกเลิกการมอบหมายงาน",
    "สอบถามรายละเอียดได้ที่ศูนย์บริการ",
    "배정 취소",
    "자세한 내용은 고객센터에 문의하세요."
  ],
  "BOOKING_CANCELLED": [
    "ยกเลิกการจองแล้ว",
    "โปรดตรวจสอบรายการงาน",
    "예약 취소",
    "운행 목록을 확인하세요."
  ],
  "BOOKING_NO_SHOW": [
    "บันทึกว่าลูกค้าไม่มาตามนัดแล้ว",
    "ตรวจสอบรายละเอียดงาน",
    "고객 노쇼 처리",
    "운행 상세를 확인하세요."
  ],
  "COMMISSION_REQUIRED": [
    "กรุณาชำระค่าคอมมิชชัน",
    "ตรวจสอบยอดที่ต้องโอน",
    "수수료 납부 안내",
    "송금할 금액을 확인하세요."
  ],
  "SETTLEMENT_REJECTED": [
    "ไม่อนุมัติการชำระเงิน",
    "โปรดตรวจสอบเหตุผลในรายละเอียดการชำระเงิน",
    "정산 반려",
    "정산 상세에서 사유를 확인하세요."
  ],
  "SETTLEMENT_APPROVED": [
    "อนุมัติการชำระเงินแล้ว",
    "ตรวจสอบรายละเอียดการชำระเงิน",
    "정산 승인",
    "정산 상세를 확인하세요."
  ],
  "FLIGHT_DELAYED": [
    "เที่ยวบินล่าช้า",
    "โปรดตรวจสอบเวลารับลูกค้า",
    "항공편 지연",
    "픽업 시간을 확인하세요."
  ],
  "FLIGHT_CANCELLED": [
    "เที่ยวบินถูกยกเลิก",
    "โปรดติดต่อผู้ดูแล",
    "항공편 취소",
    "관리자에게 문의하세요."
  ],
  "FLIGHT_LANDED": [
    "เที่ยวบินลงจอดแล้ว",
    "โปรดตรวจสอบจุดนัดพบ",
    "항공편 도착",
    "미팅 장소를 확인하세요."
  ],
  "CUSTOMER_GATE_ARRIVED": [
    "ลูกค้าถึงประตู 7 แล้ว",
    "ลูกค้ารออยู่ด้านนอกประตู 7 ชั้นผู้โดยสารขาเข้า สนามบินสุวรรณภูมิ โปรดประสานจุดรับกับผู้ดูแล",
    "고객 7번 게이트 도착",
    "고객이 수완나품 공항 입국장 7번 게이트 밖에서 기다리고 있습니다. 관리자와 픽업 장소를 확인하세요."
  ],
  "CUSTOMER_BOOKING_UPDATED": [
    "ลูกค้าอัปเดตข้อมูลการจอง",
    "โปรดตรวจสอบรายละเอียดกับผู้ดูแลก่อนเปลี่ยนแผนการเดินทาง",
    "예약 변경 안내",
    "운행 변경 전 관리자에게 변경 내용을 확인하세요."
  ]
};

// Only our explicit device labels opt in. Existing devices default to Thai.
function driverPush(notification, device) {
  if (notification.audience_role !== 'DRIVER') return notification;
  const copy = Object.hasOwn(messages, notification.type) && messages[notification.type];
  if (!copy) return notification;
  const ko = ['TRider Driver Android (ko)', 'TRider Driver Web (ko)'].includes(device.device_name);
  if (notification.type === 'CUSTOMER_GATE_ARRIVED' && String(notification.payload?.gate)==='3') {
    return ko ? {...notification,title:'고객 3번 게이트 도착',body:'수하물 수령 후 피켓 미팅 장소에 도착했습니다. 관리자와 픽업을 조율하세요.'} : notification;
  }
  if (!ko && ['CUSTOMER_GATE_ARRIVED','CUSTOMER_BOOKING_UPDATED'].includes(notification.type)
      && /[ก-๛]/.test(notification.body) && /[ก-๛]/.test(notification.title)) return notification;
  const index = ko ? 2 : 0;
  const number = notification.booking_number || notification.payload?.bookingNumber;
  return { ...notification, title: copy[index], body: (number ? number + ' · ' : '') + copy[index+1] };
}
module.exports = {driverPush};
