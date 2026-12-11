const specialPeriodText = <String, Map<String, String>>{
  'ko': {
    'menu': '특수기간 할증',
    'help':
        '태국 현지 픽업 날짜 기준입니다. 시작일과 종료일을 모두 포함하며, 활성 기간은 겹칠 수 없습니다. 차량 1대당 THB 금액을 입력하세요. 0은 할증 없음입니다. 기존 예약 금액은 바뀌지 않습니다.',
    'start': '시작일 (YYYY-MM-DD)',
    'end': '종료일 (YYYY-MM-DD)',
    'amount': '{vehicle} · 1대당 할증 (THB)',
    'active': '할증 적용',
    'add': '기간 추가',
    'empty': '등록된 할증 기간이 없습니다.',
    'invalid': '올바른 날짜와 0 이상 금액을 입력하세요. 종료일은 시작일 이후여야 합니다.',
    'failed': '저장하지 못했습니다. 날짜·금액·활성 기간 중복을 확인해 주세요.',
    'stale': '다른 관리자가 변경했습니다. 창을 닫고 새로고침 후 다시 입력해 주세요.',
    'label': '특수기간 할증',
    'note': '태국 현지 픽업 날짜에 적용되는 할증입니다. 기본 요금과 별도로 합산됩니다.',
    'saved': '저장했습니다.',
    'remove': '이 기간을 삭제할까요?',
  },
  'en': {
    'menu': 'Special-period surcharges',
    'help':
        'Based on the pickup date in Thailand. Both dates are included. Active periods cannot overlap. Enter THB per vehicle; 0 means no surcharge. Existing bookings keep their fares.',
    'start': 'Start date (YYYY-MM-DD)',
    'end': 'End date (YYYY-MM-DD)',
    'amount': '{vehicle} · surcharge per vehicle (THB)',
    'active': 'Apply surcharge',
    'add': 'Add period',
    'empty': 'No surcharge periods configured.',
    'invalid':
        'Enter valid dates and non-negative amounts. The end must not precede the start.',
    'failed':
        'Could not save. Check dates, amounts and overlapping active periods.',
    'stale':
        'Another administrator changed the settings. Close and reload before editing again.',
    'label': 'Special-period surcharge',
    'note':
        'Applies to the pickup date in Thailand and is added separately to the base fare.',
    'saved': 'Saved.',
    'remove': 'Delete this period?',
  },
  'th': {
    'menu': 'ค่าบริการเพิ่มช่วงพิเศษ',
    'help':
        'อ้างอิงวันรับตามเวลาไทย รวมวันเริ่มและวันสิ้นสุด ช่วงที่เปิดใช้ต้องไม่ทับกัน ระบุบาทต่อรถ 1 คัน ใส่ 0 หากไม่คิดเพิ่ม ไม่เปลี่ยนราคาการจองเดิม',
    'start': 'วันเริ่ม (YYYY-MM-DD)',
    'end': 'วันสิ้นสุด (YYYY-MM-DD)',
    'amount': '{vehicle} · เพิ่มต่อรถ 1 คัน (บาท)',
    'active': 'ใช้ค่าบริการเพิ่ม',
    'add': 'เพิ่มช่วงเวลา',
    'empty': 'ยังไม่มีช่วงค่าบริการเพิ่ม',
    'invalid':
        'กรอกวันที่และจำนวนเงินตั้งแต่ 0 ขึ้นไปให้ถูกต้อง วันสิ้นสุดต้องไม่ก่อนวันเริ่ม',
    'failed': 'บันทึกไม่ได้ โปรดตรวจวันที่ จำนวนเงิน และช่วงเวลาที่ทับกัน',
    'stale': 'ผู้ดูแลคนอื่นแก้ไขข้อมูลแล้ว โปรดปิดหน้าต่างและโหลดใหม่ก่อนแก้ไข',
    'label': 'ค่าบริการเพิ่มช่วงพิเศษ',
    'note': 'คิดตามวันรับในประเทศไทย และบวกแยกจากค่าโดยสารพื้นฐาน',
    'saved': 'บันทึกแล้ว',
    'remove': 'ลบช่วงเวลานี้หรือไม่?',
  },
  'ja': {
    'menu': '特別期間の割増料金',
    'help':
        'タイ現地の迎車日を基準に、開始日・終了日を含みます。有効期間の重複はできません。車1台あたりのTHB金額を入力。0は割増なし。既存予約の料金は変更しません。',
    'start': '開始日 (YYYY-MM-DD)',
    'end': '終了日 (YYYY-MM-DD)',
    'amount': '{vehicle} · 1台あたりの割増 (THB)',
    'active': '割増を適用',
    'add': '期間を追加',
    'empty': '割増期間は未登録です。',
    'invalid': '正しい日付と0以上の金額を入力してください。終了日は開始日以降にしてください。',
    'failed': '保存できません。日付・金額・有効期間の重複を確認してください。',
    'stale': '別の管理者が変更しました。閉じて再読み込み後に編集してください。',
    'label': '特別期間の割増料金',
    'note': 'タイ現地の迎車日に適用され、基本料金に別途加算されます。',
    'saved': '保存しました。',
    'remove': 'この期間を削除しますか？',
  },
  'zh': {
    'menu': '特殊时段附加费',
    'help': '按泰国当地接车日期计算，包含开始日和结束日。启用时段不可重叠。输入每辆车的泰铢金额，0表示不加收。已有订单价格不变。',
    'start': '开始日期 (YYYY-MM-DD)',
    'end': '结束日期 (YYYY-MM-DD)',
    'amount': '{vehicle} · 每辆车附加费 (THB)',
    'active': '启用附加费',
    'add': '添加时段',
    'empty': '尚未设置附加费时段。',
    'invalid': '请输入有效日期及不小于0的金额，结束日不得早于开始日。',
    'failed': '保存失败，请检查日期、金额及启用时段是否重叠。',
    'stale': '其他管理员已修改，请关闭并刷新后重新编辑。',
    'label': '特殊时段附加费',
    'note': '按泰国当地接车日期收取，与基础车费分开列明并合计。',
    'saved': '已保存。',
    'remove': '删除此时段？',
  },
  'zh-TW': {
    'menu': '特殊時段附加費',
    'help': '依泰國當地接車日期計算，包含開始日及結束日。啟用時段不可重疊。輸入每輛車的泰銖金額，0表示不加收。既有訂單價格不變。',
    'start': '開始日期 (YYYY-MM-DD)',
    'end': '結束日期 (YYYY-MM-DD)',
    'amount': '{vehicle} · 每輛車附加費 (THB)',
    'active': '啟用附加費',
    'add': '新增時段',
    'empty': '尚未設定附加費時段。',
    'invalid': '請輸入有效日期及不小於0的金額，結束日不得早於開始日。',
    'failed': '儲存失敗，請檢查日期、金額及啟用時段是否重疊。',
    'stale': '其他管理員已修改，請關閉並重新整理後再編輯。',
    'label': '特殊時段附加費',
    'note': '依泰國當地接車日期收取，與基本車資分開列明並合計。',
    'saved': '已儲存。',
    'remove': '刪除此時段？',
  },
  'ru': {
    'menu': 'Надбавки в особые периоды',
    'help':
        'По дате подачи автомобиля в Таиланде, включая обе даты. Активные периоды не должны пересекаться. Сумма в THB за автомобиль; 0 — без надбавки. Цены существующих бронирований сохраняются.',
    'start': 'Дата начала (YYYY-MM-DD)',
    'end': 'Дата окончания (YYYY-MM-DD)',
    'amount': '{vehicle} · надбавка за автомобиль (THB)',
    'active': 'Применять надбавку',
    'add': 'Добавить период',
    'empty': 'Периоды надбавок не настроены.',
    'invalid':
        'Введите корректные даты и неотрицательные суммы. Окончание не может быть раньше начала.',
    'failed':
        'Не удалось сохранить. Проверьте даты, суммы и пересечение активных периодов.',
    'stale':
        'Настройки изменены другим администратором. Закройте окно и обновите данные перед редактированием.',
    'label': 'Надбавка за особый период',
    'note':
        'Применяется по дате подачи в Таиланде и добавляется к базовой стоимости отдельной строкой.',
    'saved': 'Сохранено.',
    'remove': 'Удалить этот период?',
  },
};

const specialPeriodActions = <String, List<String>>{
  'ko': [
    '취소',
    '저장',
    '수정',
    '삭제',
    '새로고침',
    '할증이 변경되었습니다. 차량·요금을 다시 확인한 뒤 예약을 확정해 주세요.',
  ],
  'en': [
    'Cancel',
    'Save',
    'Edit',
    'Delete',
    'Reload',
    'The surcharge changed. Review the vehicle and fare again before confirming.',
  ],
  'th': [
    'ยกเลิก',
    'บันทึก',
    'แก้ไข',
    'ลบ',
    'โหลดใหม่',
    'ค่าบริการเพิ่มเปลี่ยนแล้ว โปรดตรวจรถและราคาอีกครั้งก่อนยืนยันการจอง',
  ],
  'ja': [
    'キャンセル',
    '保存',
    '編集',
    '削除',
    '再読み込み',
    '割増料金が変更されました。車両と料金を再確認してから予約を確定してください。',
  ],
  'zh': ['取消', '保存', '编辑', '删除', '刷新', '附加费已变更，请重新确认车辆和价格后再提交预约。'],
  'zh-TW': ['取消', '儲存', '編輯', '刪除', '重新整理', '附加費已變更，請重新確認車輛及價格後再送出預約。'],
  'ru': [
    'Отмена',
    'Сохранить',
    'Изменить',
    'Удалить',
    'Обновить',
    'Надбавка изменилась. Проверьте автомобиль и стоимость ещё раз перед подтверждением.',
  ],
};
String? specialPeriodAction(String language, String key) {
  final i = [
    'cancel',
    'save',
    'edit',
    'delete',
    'refresh',
    'changed',
  ].indexOf(key);
  return i < 0
      ? null
      : (specialPeriodActions[language] ?? specialPeriodActions['en']!)[i];
}
