import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_receipt_email_card.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';
import 'package:frontend/l10n/app_localizations.dart';

class Api extends AdminDispatchApiService {
  String invoiceEmail = "qa@example.invalid";
  String? previewAddress;
  int sentCount = 0;
  bool? requestedResend;
  @override
  Future<Map<String, dynamic>> getInvoiceEmailState(String n) async => {
    'eligible': true,
    'configured': true,
    'email': invoiceEmail,
    'sentCount': sentCount, if(sentCount>0)'lastSentAt':'2027-01-01 09:15',
    'resend': sentCount > 0,
    'locale': 'ko',
  };
  @override
  Future<Map<String, dynamic>> previewInvoiceEmail(
    String n,
    Map<String, dynamic> body,
  ) async => {...await previewReceiptEmail(n, body), 'subject': 'QA 인보이스'};
  @override
  Future<Map<String, dynamic>> sendInvoiceEmail(
    String n,
    Map<String, dynamic> body,
  ) async {
    requestedResend = body['resend'] == true;
    sends++;
    sentCount++;
    return getInvoiceEmailState(n);
  }

  int previews = 0, sends = 0, confirmations = 0;
  String paymentStatus = "UNPAID";
  bool confirmationResponseLost = false;
  final bool eligible;
  Api({this.eligible = true});
  @override
  Future<Map<String, dynamic>> getReceiptEmailState(String n) async => {
    'eligible': eligible,
    'configured': true,
    'email': '',
    'locale': 'ko',
    'payment': {
      'status': paymentStatus,
      'amount': 1100,
      'currency': 'THB',
      'canConfirm': paymentStatus != 'PAID',
    },
  };
  @override
  Future<Map<String, dynamic>> confirmCustomerPayment(
    String n,
    Map<String, dynamic> body,
  ) async {
    confirmations++;
    paymentStatus = 'PAID';
    if (confirmationResponseLost) throw Exception('response lost');
    return getReceiptEmailState(n);
  }

  @override
  Future<Map<String, dynamic>> previewReceiptEmail(
    String n,
    Map<String, dynamic> body,
  ) async {
    previewAddress = body['email'] as String?;
    previews++;
    return {
      'subject': 'QA 영수증',
      'text': '결제 확인 금액: 1,100 바트',
      'previewHash': 'abc',
      'attachments': [
        {
          'filename': 'QA.pdf',
          'content': 'JVBERi0xLjM=',
          'encoding': 'base64',
          'contentType': 'application/pdf',
        },
      ],
    };
  }

  @override
  Future<Map<String, dynamic>> sendReceiptEmail(
    String n,
    Map<String, dynamic> body,
  ) async {
    sends++;
    return {
      'eligible': false,
      'configured': true,
      'delivery': {'status': 'DELIVERED'},
    };
  }
}

Widget host(Api api, {String locale = 'ko', bool invoice = false}) =>
    MaterialApp(
      locale: Locale(locale),
      supportedLocales: AppLocalizations.supportedLanguages
          .map(Locale.new)
          .toList(),
      localizationsDelegates: [
        AppLocalizationsDelegate(locale),
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(
        body: SingleChildScrollView(
          child: invoice
              ? ExpansionTile(
                  key: const PageStorageKey('invoice_QA_OPEN'),
                  title: const Text('Invoice'),
                  children: [
                    AdminReceiptEmailCard(
                      invoice: true,
                      bookingNumber: 'TX209901010201',
                      api: api,
                    ),
                  ],
                )
              : AdminReceiptEmailCard(
                  key: ValueKey(api),
                  invoice: invoice,
                  bookingNumber: 'TX209901010201',
                  api: api,
                ),
        ),
      ),
    );
void main() {
  testWidgets(
    'empty invoice email in expanded booking detail allows PDF without sending',
    (t) async {
      final a = Api()..invoiceEmail = '';
      await t.pumpWidget(host(a, invoice: true));
      await t.pumpAndSettle();
      await t.tap(find.text('Invoice'));
      await t.pumpAndSettle();
      expect(t.takeException(), isNull);
      final field = find.byType(TextField);
      expect(t.widget<TextField>(field).controller!.text, isEmpty);
      await t.enterText(field, 'invalid');
      await t.tap(find.text('미리보기'));
      await t.pumpAndSettle();
      expect(a.previews, 0);
      await t.enterText(field, 'manual@example.invalid');
      await t.tap(find.text('미리보기'));
      await t.pumpAndSettle();
      expect(a.previewAddress, 'manual@example.invalid');
      expect(a.previews, 1);
      final pdf = find.text('인보이스 PDF 다운로드');
      await t.ensureVisible(pdf);
      await t.tap(pdf);
      await t.pumpAndSettle();
      expect(t.takeException(), isNull);
      await t.enterText(field, 'other@example.invalid');
      await t.pumpAndSettle();
      expect(pdf, findsNothing);
      expect(a.sends, 0);
      expect(a.confirmations, 0);
    },
  );
  testWidgets(
    'invoice resend counts confirmed deliveries and clears approval',
    (t) async {
      final a = Api()..sentCount = 2;
      await t.pumpWidget(host(a, invoice: true));
      await t.pumpAndSettle();
      await t.tap(find.text('Invoice'));
      await t.pumpAndSettle();
      expect(find.text('2회 발송 완료'), findsOneWidget);
      expect(find.textContaining('2027-01-01 09:15'),findsOneWidget);
      await t.tap(find.text('미리보기'));
      await t.pumpAndSettle();
      final resend = find.text('인보이스 재발송');
      await t.ensureVisible(resend);
      await t.tap(resend);
      await t.pumpAndSettle();
      expect(a.sends, 0);
      expect(find.textContaining('PDF 인보이스를 재발송'), findsOneWidget);
      await t.tap(find.text('발송 확정'));
      await t.pumpAndSettle();
      expect(a.requestedResend, true);
      expect(find.text('3회 발송 완료'), findsOneWidget);
      expect(resend, findsNothing);
    },
  );
  testWidgets('invoice previews PDF and requires explicit approval', (t) async {
    final a = Api();
    await t.pumpWidget(host(a, invoice: true));
    await t.pumpAndSettle();
    await t.tap(find.text('Invoice'));
    await t.pumpAndSettle();
    expect(find.text('인보이스 이메일'), findsOneWidget);
    expect(find.text('고객 결제 확인'), findsNothing);
    await t.tap(find.text('미리보기'));
    await t.pumpAndSettle();
    expect(find.text('인보이스 PDF 다운로드'), findsOneWidget);
    await t.ensureVisible(find.text('이 주소로 발송'));
    await t.tap(find.text('이 주소로 발송'));
    await t.pumpAndSettle();
    expect(a.sends, 0);
    expect(find.textContaining('예약에 저장된 이메일은 변경되지 않습니다'), findsOneWidget);
    await t.tap(find.text('발송 확정'));
    await t.pumpAndSettle();
    expect(a.sends, 1);
  });
  testWidgets(
    'lost payment response refreshes status without repeating confirmation',
    (t) async {
      final api = Api()..confirmationResponseLost = true;
      await t.pumpWidget(host(api));
      await t.pumpAndSettle();
      await t.tap(find.text('고객 결제 확인'));
      await t.pumpAndSettle();
      await t.enterText(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.byType(TextField),
        ),
        '현금 수령 확인',
      );
      await t.pump();
      await t.tap(find.text('결제 수령 확인'));
      await t.pumpAndSettle();
      expect(api.confirmations, 1);
      expect(api.sends, 0);
      expect(find.text('고객 결제 확인 완료'), findsOneWidget);
      expect(
        find.text(AppLocalizations('ko').t('admin_customer_payment_failed')),
        findsNothing,
      );
    },
  );

  for (final locale in ['ko', 'en', 'th', 'ja', 'zh']) {
    testWidgets('payment dialog at 375px in $locale', (t) async {
      await t.binding.setSurfaceSize(const Size(375, 800));
      addTearDown(() => t.binding.setSurfaceSize(null));
      final api = Api();
      await t.pumpWidget(host(api, locale: locale));
      await t.pumpAndSettle();
      final l = AppLocalizations(locale);
      await t.tap(find.text(l.t('admin_customer_payment_confirm')));
      await t.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(t.takeException(), isNull);
      await t.tap(find.text(l.t('admin_receipt_cancel')));
      await t.pumpAndSettle();
      expect(api.confirmations, 0);
    });
  }

  testWidgets(
    'payment confirmation requires reason, cancels safely, retains email and clears old preview',
    (t) async {
      final api = Api();
      await t.pumpWidget(host(api));
      await t.pumpAndSettle();
      await t.enterText(find.byType(TextField).first, 'qa@example.invalid');
      await t.tap(find.text('미리보기'));
      await t.pumpAndSettle();
      expect(api.previews, 1);
      await t.ensureVisible(find.text('고객 결제 확인'));
      await t.tap(find.text('고객 결제 확인'));
      await t.pumpAndSettle();
      expect(
        t
            .widget<FilledButton>(find.widgetWithText(FilledButton, '결제 수령 확인'))
            .onPressed,
        isNull,
      );
      await t.tap(find.text('취소'));
      await t.pumpAndSettle();
      expect(api.confirmations, 0);
      await t.tap(find.text('고객 결제 확인'));
      await t.pumpAndSettle();
      await t.enterText(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.byType(TextField),
        ),
        '현금 수령 확인',
      );
      await t.pump();
      await t.tap(find.text('결제 수령 확인'));
      await t.pumpAndSettle();
      expect(api.confirmations, 1);
      expect(api.sends, 0);
      expect(find.text('고객 결제 확인 완료'), findsOneWidget);
      expect(find.text('이 주소로 발송'), findsNothing);
      expect(find.text('qa@example.invalid'), findsOneWidget);
      expect(find.text('고객 결제 확인'), findsNothing);
      expect(t.takeException(), isNull);
    },
  );

  testWidgets('preview only, explicit confirm once, then sending is locked', (
    t,
  ) async {
    final a = Api();
    await t.pumpWidget(host(a));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), 'late@example.invalid');
    await t.tap(find.text('미리보기'));
    await t.pumpAndSettle();
    expect(a.previews, 1);
    expect(a.sends, 0);
    expect(find.text('QA 영수증'), findsOneWidget);
    await t.ensureVisible(find.text('이 주소로 발송'));
    await t.tap(find.text('이 주소로 발송'));
    await t.pumpAndSettle();
    expect(a.sends, 0);
    expect(find.textContaining('late@example.invalid'), findsWidgets);
    await t.tap(find.text('발송 확정'));
    await t.pumpAndSettle();
    expect(a.sends, 1);
    expect(find.textContaining('메일 서버에서 접수'), findsOneWidget);
    expect(find.text('이 주소로 발송'), findsNothing);
  });
  testWidgets('invalid address is rejected; email edits invalidate preview', (
    t,
  ) async {
    final a = Api();
    await t.pumpWidget(host(a));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), 'invalid');
    await t.tap(find.text('미리보기'));
    await t.pumpAndSettle();
    expect(a.previews, 0);
    expect(find.text('올바른 이메일 주소를 입력해 주세요.'), findsOneWidget);
    await t.enterText(find.byType(TextField), 'late@example.invalid');
    await t.tap(find.text('미리보기'));
    await t.pumpAndSettle();
    await t.enterText(find.byType(TextField), 'changed@example.invalid');
    await t.pumpAndSettle();
    expect(find.text('이 주소로 발송'), findsNothing);
    expect(a.sends, 0);
  });
  for (final lang in ['ko', 'en', 'th', 'ja', 'zh']) {
    testWidgets('blocked and missing-email card fits 375px $lang', (t) async {
      t.view.physicalSize = const Size(375, 812);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      await t.pumpWidget(host(Api(), locale: lang));
      await t.pumpAndSettle();
      expect(find.byType(TextField), findsOneWidget);
      expect(t.takeException(), isNull);
      await t.pumpWidget(host(Api(eligible: false), locale: lang));
      await t.pumpAndSettle();
      expect(find.byType(TextField), findsNothing);
      expect(t.takeException(), isNull);
    });
  }
}
