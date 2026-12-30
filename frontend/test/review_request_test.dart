import 'package:frontend/l10n/review_request_message.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/features/booking/widgets/booking_review_form.dart';
import 'package:frontend/features/admin_dispatch/widgets/admin_review_request_card.dart';
import 'package:frontend/l10n/app_localizations.dart';
import 'package:frontend/features/admin_dispatch/services/admin_dispatch_api_service.dart';

class ReviewRequestApiFake extends AdminDispatchApiService {
  final state = <String, dynamic>{
    'eligible': true,
    'followUp': 'MANUAL',
    'locale': 'ko',
    'status': 'NOT_REQUESTED',
    'optedOut': false,
    'googleReviewUrl': 'https://g.page/r/abc/review',
  };
  final actions = <Map<String, dynamic>>[];
  @override
  Future<Map<String, dynamic>> getReviewRequest(String number) async => state;
  @override
  Future<Map<String, dynamic>> recordReviewRequest(
    String number,
    Map<String, dynamic> body,
  ) async {
    actions.add(body);
    if (body['action'] == 'COPY') state['status'] = 'COPIED';
    if (body['action'] == 'SENT') state['status'] = 'SENT';
    if (body['action'] == 'OPT_OUT') state['optedOut'] = body['optedOut'];
    return {...state};
  }
}

Widget host(Widget child, String locale) => MaterialApp(
  locale: Locale(locale),
  supportedLocales: AppLocalizations.supportedLanguages
      .map((code) => Locale(code))
      .toList(),
  localizationsDelegates: [
    AppLocalizationsDelegate(locale),
    GlobalMaterialLocalizations.delegate,
    GlobalWidgetsLocalizations.delegate,
    GlobalCupertinoLocalizations.delegate,
  ],
  home: Scaffold(body: SingleChildScrollView(child: child)),
);

void main() {
  testWidgets(
    'administrator copy records only copy; sent hides actions and opt-out disables actions',
    (tester) async {
      tester.view.physicalSize = const Size(1440, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async => null,
      );
      addTearDown(
        () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          null,
        ),
      );
      final api = ReviewRequestApiFake();
      await tester.pumpWidget(
        host(
          AdminReviewRequestCard(
            bookingNumber: 'TX202610140001',
            api: api,
            contactChannel: 'LINE',
          ),
          'ko',
        ),
      );
      await tester.pumpAndSettle();
      expect(api.actions, isEmpty);
      expect(find.text('LINE'), findsOneWidget);
      await tester.tap(find.text('메시지 복사'));
      await tester.pumpAndSettle();
      expect(api.actions.single['action'], 'COPY');
      expect(find.text('복사함 · 발송 미확인'), findsWidgets);
      await tester.tap(find.text('직접 발송 완료'));
      await tester.pumpAndSettle();
      expect(api.actions.last, {
        'action': 'SENT',
        'locale': 'ko',
        'channel': 'LINE',
      });
      expect(find.text('직접 발송 완료'), findsNothing);
      expect(api.actions.length, 2);
      await tester.tap(find.byType(Checkbox));
      await tester.pumpAndSettle();
      expect(api.actions.last, {'action': 'OPT_OUT', 'optedOut': true});
      expect(find.text('메시지 복사'), findsNothing);
    },
  );

  testWidgets(
    '375px manual card does not guess the channel or duplicate a stale request',
    (tester) async {
      tester.view.physicalSize = const Size(375, 900);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final api = ReviewRequestApiFake();
      await tester.pumpWidget(
        host(
          AdminReviewRequestCard(bookingNumber: 'TX202610140001', api: api),
          'ko',
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      final sent = find.byKey(const ValueKey('manual_review_sent'));
      expect(tester.widget<CheckboxListTile>(sent).onChanged, isNull);
      final copy = find.byKey(const ValueKey('manual_review_copy'));
      expect(tester.widget<OutlinedButton>(copy).onPressed, isNotNull);
      api.state['status'] = 'SENT';
      await tester.ensureVisible(copy);
      await tester.tap(copy);
      await tester.pumpAndSettle();
      expect(api.actions, isEmpty);
      expect(copy, findsNothing);
      expect(sent, findsNothing);
      expect(find.text('보냄'), findsOneWidget);
    },
  );
  for (final status in ['HOLD', 'DELIVERED', 'REVIEWED', 'OPT_OUT']) {
    testWidgets('manual controls absent for $status', (tester) async {
      final api = ReviewRequestApiFake();
      if (status == 'OPT_OUT') {
        api.state['optedOut'] = true;
      } else {
        api.state['followUp'] = status;
      }
      await tester.pumpWidget(
        host(
          AdminReviewRequestCard(bookingNumber: 'TX202610140001', api: api),
          'ko',
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('manual_review_copy')), findsNothing);
      expect(find.byKey(const ValueKey('manual_review_sent')), findsNothing);
      expect(api.actions, isEmpty);
    });
  }
  for (final locale in AppLocalizations.customerSupportedLanguages) {
    testWidgets(
      'manual copy $locale matches preview and contains no booking URL',
      (tester) async {
        tester.view.physicalSize = const Size(375, 1000);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        String? copied;
        final messenger = tester.binding.defaultBinaryMessenger;
        messenger.setMockMethodCallHandler(SystemChannels.platform, (
          call,
        ) async {
          if (call.method == 'Clipboard.setData') {
            copied = call.arguments['text'];
          }
          return null;
        });
        addTearDown(
          () =>
              messenger.setMockMethodCallHandler(SystemChannels.platform, null),
        );
        final api = ReviewRequestApiFake();
        api.state['locale'] = locale;
        await tester.pumpWidget(
          host(
            AdminReviewRequestCard(bookingNumber: 'TX202610140001', api: api),
            'ko',
          ),
        );
        await tester.pumpAndSettle();
        final expected = reviewRequestMessage(
          locale,
          api.state['googleReviewUrl'] as String,
        );
        expect(find.text(expected), findsOneWidget);
        final copy = find.byKey(const ValueKey('manual_review_copy'));
        await tester.ensureVisible(copy);
        await tester.tap(copy);
        await tester.pumpAndSettle();
        expect(copied, expected);
        expect(api.actions.single, {'action': 'COPY', 'locale': locale});
        api.state['googleReviewUrl'] = '';
        await tester.tap(copy);
        await tester.pumpAndSettle();
        expect(tester.widget<OutlinedButton>(copy).onPressed, isNull);
        expect(api.actions, hasLength(1));
        expect(tester.takeException(), isNull);
      },
    );
    test('manual message $locale has exactly one Google link', () {
      const url = 'https://g.page/r/abc/review';
      final text = reviewRequestMessage(locale, url);
      expect(RegExp(r'https?://\S+').allMatches(text).map((m) => m[0]), [url]);
      expect(text, contains('😊'));
      expect(text, isNot(contains('bookingNumber')));
      expect(text, isNot(contains('guestAccessToken')));
      expect(text, isNot(contains('/booking/lookup')));
      for (final bad in [
        '',
        'https://trider.taxi/booking/lookup',
        'https://g.page.fake.org/r/abc/review',
        '$url https://example.org',
      ]) {
        expect(reviewRequestMessage(locale, bad), isEmpty);
      }
    });
  }
  for (final locale in AppLocalizations.supportedLanguages) {
    test('review UI labels $locale', () {
      for (final key in [
        'review_experience_title',
        'review_google_button',
        'admin_review_request_filter',
        'admin_review_request_opt_out',
      ]) {
        expect(AppLocalizations(locale).t(key), isNot(key));
      }
    });
    for (final rating in [1, 5]) {
      testWidgets(
        '375px $locale submitted $rating-star review never hides Google',
        (tester) async {
          tester.view.physicalSize = const Size(375, 900);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);
          await tester.pumpWidget(
            host(
              BookingReviewForm(
                bookingNumber: 'TX202610140001',
                googleReviewUrl: 'https://g.page/r/abc/review',
                initialState: {
                  'eligible': true,
                  'submitted': true,
                  'rating': rating,
                },
              ),
              locale,
            ),
          );
          await tester.pumpAndSettle();
          expect(
            find.byKey(const ValueKey('google_review_button')),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull);
        },
      );
    }
  }
  testWidgets('missing Google setting leaves internal review available', (
    tester,
  ) async {
    await tester.pumpWidget(
      host(
        const BookingReviewForm(
          bookingNumber: 'TX202610140001',
          googleReviewUrl: '',
          initialState: {'eligible': true, 'submitted': false},
        ),
        'ko',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('google_review_button')), findsNothing);
    expect(find.byKey(const ValueKey('review_rating_1')), findsOneWidget);
  });
  testWidgets('driverless or unfinished trip does not expose review actions', (
    tester,
  ) async {
    await tester.pumpWidget(
      host(
        const BookingReviewForm(
          bookingNumber: 'TX202610140001',
          googleReviewUrl: 'https://g.page/r/abc/review',
          initialState: {'eligible': false, 'submitted': false},
        ),
        'ko',
      ),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('google_review_button')), findsNothing);
    expect(find.byKey(const ValueKey('review_rating_1')), findsNothing);
  });
}
