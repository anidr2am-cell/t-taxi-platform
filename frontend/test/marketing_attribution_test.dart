import 'package:flutter_test/flutter_test.dart';
import 'package:frontend/core/analytics/analytics_consent.dart';
import 'package:frontend/core/analytics/marketing_attribution.dart';

class UnwritableStorage extends InMemoryMarketingAttributionStorage {
  @override
  void write(String key, String value) {}
}

void main() {
  test('consented source survives failed writes for this page only', () {
    for (final early in [true, false]) {
      final store = UnwritableStorage();
      final c = MarketingAttributionCoordinator(
        service: MarketingAttributionService(store),
      );
      c.captureLanding(
        uri: Uri.parse('https://trider.taxi/booking?utm_source=naver'),
        analyticsGranted: early,
        analyticsDenied: false,
      );
      if (!early) {
        expect(c.snapshotForBooking(), isNull);
        c.onAnalyticsGranted();
      }
      expect(c.snapshotForBooking()?.firstTouch?.source, 'naver');
      expect(MarketingAttributionService(store).readSnapshot().isEmpty, isTrue);
      c.onAnalyticsDenied();
      expect(c.snapshotForBooking(), isNull);
    }
  });

  test('AI referral reaches booking and analytics only with consent', () {
    for (final entry in {
      'chatgpt.com': 'chatgpt',
      'chat.openai.com': 'chatgpt',
      'claude.ai': 'claude',
      'gemini.google.com': 'gemini',
      'perplexity.ai': 'perplexity',
      'www.perplexity.ai': 'perplexity',
    }.entries) {
      for (final relay in [false, true]) {
        final c = MarketingAttributionCoordinator(
          service: MarketingAttributionService(InMemoryMarketingAttributionStorage()),
        );
        c.captureLanding(
          uri: Uri.parse('https://trider.taxi/booking').replace(
            fragment: relay ? 'tride_ref=${entry.value}' : null,
          ),
          documentReferrer: relay
              ? 'https://trider.taxi/blog/suvarnabhumi-to-pattaya'
              : 'https://${entry.key}/private-thread?prompt=secret',
          analyticsGranted: false,
          analyticsDenied: false,
        );
        expect(c.snapshotForBooking(), isNull);
        c.onAnalyticsGranted();
        final snapshot = c.snapshotForBooking()!;
        expect(snapshot.analyticsParams()['traffic_source'], entry.value);
        expect(snapshot.toApiJson()['lastTouch']['source'], entry.value);
        expect(snapshot.toApiJson().toString(), isNot(contains('private-thread')));
        c.onAnalyticsDenied();
        expect(c.snapshotForBooking(), isNull);
      }
    }
  });

  test('internal handoff persists only after consent and does not invent source', () {
    final c = MarketingAttributionCoordinator(service:
        MarketingAttributionService(InMemoryMarketingAttributionStorage()));
    final uri = Uri.parse('https://trider.taxi/booking?lang=ko#tride_ref=naver');
    c.captureLanding(uri: uri, documentReferrer: 'https://trider.taxi/blog/post',
        analyticsGranted: false, analyticsDenied: false);
    expect(c.snapshotForBooking(), isNull);
    c.onAnalyticsGranted();
    final data = c.snapshotForBooking()!.toApiJson();
    expect(data['lastTouch']['source'], 'naver');
    expect(data['lastTouch']['medium'], 'referral');
    expect(data['firstTouch']['landingPage'], '/booking');
    c.onAnalyticsDenied();
    expect(c.snapshotForBooking(), isNull);
    for (final ref in ['', 'https://example.org/', 'https://trider.taxi/admin']) {
      expect(MarketingAttributionService.touchFromUri(
          uri: uri, documentReferrer: ref)!.source, isNull);
    }
    expect(MarketingAttributionService.touchFromUri(
        uri: uri.replace(query: 'utm_source=partner'),
        documentReferrer: 'https://trider.taxi/')!.source, 'partner');
    expect(MarketingAttributionService.touchFromUri(
        uri: uri.replace(fragment: 'tride_ref=madeup'),
        documentReferrer: 'https://trider.taxi/')!.source, isNull);
  });

  test('consented app referrer reaches API without inventing a campaign', () {
    final storage = InMemoryMarketingAttributionStorage();
    final coordinator = MarketingAttributionCoordinator(
      service: MarketingAttributionService(storage),
    );
    coordinator.captureLanding(
      uri: Uri.parse('https://trider.taxi/booking'),
      documentReferrer: 'android-app://com.google.android.googlequicksearchbox/',
      analyticsGranted: false,
      analyticsDenied: false,
    );
    expect(coordinator.snapshotForBooking(), isNull);
    coordinator.onAnalyticsGranted();
    final payload = coordinator.snapshotForBooking()!.toApiJson();
    for (final key in ['firstTouch', 'lastTouch']) {
      expect(payload[key]['source'], 'google_app');
      expect(payload[key]['medium'], 'referral');
      expect(payload[key]['campaign'], isNull);
    }
    coordinator.onAnalyticsDenied();
    expect(coordinator.snapshotForBooking(), isNull);
  });

  test('legacy referral and explicit tags stay distinct', () {
    final touch = MarketingTouch.fromJson({
      'referrer_host': 'blog.naver.com',
      'landing_page': '/',
    });
    expect(touch.toApiJson()['source'], 'naver');
    final tagged = MarketingAttributionService.touchFromUri(
      uri: Uri.parse('https://trider.taxi/?utm_source=partner'),
      documentReferrer: 'https://www.google.com/',
    );
    expect(tagged!.source, 'partner');
    expect(tagged.medium, isNull);
    for (final host in ['accounts.google.com', 'google.com.evil.org', 'trider.taxi']) {
      final other = MarketingAttributionService.touchFromUri(
        uri: Uri.parse('https://trider.taxi/booking'),
        documentReferrer: 'https://$host/',
      );
      expect(other?.source, isNull);
    }
  });

  group('MarketingAttributionSanitizer', () {
    test('round trips stored hostname and accepts full referrer URL', () {
      expect(
        MarketingAttributionSanitizer.referrerHost('l.facebook.com'),
        'l.facebook.com',
      );
      expect(
        MarketingAttributionSanitizer.referrerHost(
          'https://l.facebook.com/private?q=secret',
        ),
        'l.facebook.com',
      );
    });
    test('rejects email-like utm values', () {
      expect(
        MarketingAttributionSanitizer.utmValue('user@example.com'),
        isNull,
      );
    });

    test('landing path excludes query and fragment', () {
      expect(
        MarketingAttributionSanitizer.landingPath(
          Uri.parse('https://trider.taxi/booking?utm_source=x#frag'),
        ),
        '/booking',
      );
    });
  });

  group('MarketingAttributionService TTL', () {
    late InMemoryMarketingAttributionStorage storage;
    late MarketingAttributionService service;

    setUp(() {
      storage = InMemoryMarketingAttributionStorage();
      service = MarketingAttributionService(storage);
    });

    test('expires stored touch after TTL', () {
      final now = DateTime.utc(2026, 1, 1);
      service.applySnapshot(
        MarketingAttributionSnapshot(
          firstTouch: MarketingTouch(
            source: 'google',
            medium: 'cpc',
            capturedAt: now.toIso8601String(),
            expiresAt: now.add(const Duration(days: 90)).toIso8601String(),
          ),
        ),
        now: now,
      );

      final expiredRead = service.readSnapshot(
        now: now.add(const Duration(days: 91)),
      );
      expect(expiredRead.firstTouch, isNull);
      expect(storage.read(MarketingAttributionService.firstTouchKey), isNull);
    });
  });

  group('MarketingAttributionCoordinator consent', () {
    late InMemoryMarketingAttributionStorage storage;
    late MarketingAttributionCoordinator coordinator;

    setUp(() {
      storage = InMemoryMarketingAttributionStorage();
      coordinator = MarketingAttributionCoordinator(
        service: MarketingAttributionService(storage),
      );
    });

    test(
      'static landing snapshot survives booking and OAuth reload, preserving post content',
      () {
        final now = DateTime.utc(2026, 10, 27);
        final service = MarketingAttributionService(storage);
        service.applySnapshot(
          MarketingAttributionSnapshot(
            firstTouch: MarketingTouch(
              source: 'facebook',
              medium: 'organic_social',
              campaign: '202610_family_tour',
              content: 'feed_20261027',
              landingPage: '/',
              referrerHost: 'l.facebook.com',
              capturedAt: now.toIso8601String(),
            ),
            lastTouch: MarketingTouch(
              source: 'facebook',
              content: 'feed_20261027',
              landingPage: '/',
              capturedAt: now.toIso8601String(),
            ),
          ),
          now: now,
        );
        for (final path in ['/booking', '/auth/kakao/callback', '/admin']) {
          coordinator.captureLanding(
            uri: Uri.parse('https://trider.taxi$path'),
            documentReferrer: 'https://trider.taxi/',
            analyticsGranted: true,
            analyticsDenied: false,
            now: now,
          );
        }
        final payload = coordinator.snapshotForBooking(now: now)!.toApiJson();
        expect(
          (payload['firstTouch'] as Map)['referrerHost'],
          'l.facebook.com',
        );
        expect((payload['lastTouch'] as Map)['content'], 'feed_20261027');
        expect((payload['firstTouch'] as Map)['landingPage'], '/');
      },
    );

    test('staff entry is ignored and legacy admin first touch is removed', () {
      final now = DateTime.utc(2026, 10, 27);
      coordinator.captureLanding(
        uri: Uri.parse('https://trider.taxi/admin'),
        analyticsGranted: true,
        analyticsDenied: false,
        now: now,
      );
      expect(coordinator.snapshotForBooking(now: now), isNull);
      MarketingAttributionService(storage).applySnapshot(
        MarketingAttributionSnapshot(
          firstTouch: MarketingTouch(
            landingPage: '/admin',
            capturedAt: now.toIso8601String(),
          ),
        ),
        now: now,
      );
      coordinator.captureLanding(
        uri: Uri.parse(
          'https://trider.taxi/booking?utm_source=instagram&utm_content=feed_20261029',
        ),
        analyticsGranted: true,
        analyticsDenied: false,
        now: now,
      );
      expect(
        coordinator.snapshotForBooking(now: now)?.firstTouch?.source,
        'instagram',
      );
    });

    test(
      'same-site UTM cannot replace campaign, but a new external post can',
      () {
        final now = DateTime.utc(2026, 10, 27);
        coordinator.captureLanding(
          uri: Uri.parse(
            'https://trider.taxi/?utm_source=facebook&utm_content=post_a',
          ),
          analyticsGranted: true,
          analyticsDenied: false,
          now: now,
        );
        coordinator.captureLanding(
          uri: Uri.parse(
            'https://trider.taxi/booking?utm_source=blog&utm_content=internal',
          ),
          documentReferrer: 'https://trider.taxi/blog/test',
          analyticsGranted: true,
          analyticsDenied: false,
          now: now,
        );
        expect(
          coordinator.snapshotForBooking(now: now)?.lastTouch?.content,
          'post_a',
        );
        coordinator.captureLanding(
          uri: Uri.parse(
            'https://trider.taxi/?utm_source=facebook&utm_content=post_b',
          ),
          analyticsGranted: true,
          analyticsDenied: false,
          now: now,
        );
        expect(
          coordinator.snapshotForBooking(now: now)?.firstTouch?.content,
          'post_a',
        );
        expect(
          coordinator.snapshotForBooking(now: now)?.lastTouch?.content,
          'post_b',
        );
      },
    );

    test('unknown consent keeps pending in memory only', () {
      coordinator.captureLanding(
        uri: Uri.parse(
          'https://trider.taxi/?utm_source=naver_blog&utm_medium=organic',
        ),
        analyticsGranted: false,
        analyticsDenied: false,
      );

      expect(storage.read(MarketingAttributionService.firstTouchKey), isNull);
      expect(coordinator.snapshotForBooking()?.firstTouch?.source, isNull);
    });

    test('grant persists pending snapshot with TTL fields', () {
      coordinator.captureLanding(
        uri: Uri.parse(
          'https://trider.taxi/booking?utm_source=naver_blog&utm_medium=organic',
        ),
        analyticsGranted: false,
        analyticsDenied: false,
        now: DateTime.utc(2026, 9, 2),
      );
      coordinator.onAnalyticsGranted(now: DateTime.utc(2026, 9, 2));

      final snapshot = coordinator.snapshotForBooking(
        now: DateTime.utc(2026, 9, 2),
      );
      expect(snapshot?.firstTouch?.source, 'naver_blog');
      expect(snapshot?.firstTouch?.expiresAt, isNotEmpty);
      expect(
        storage.read(MarketingAttributionService.firstTouchKey),
        isNotNull,
      );
    });

    test('deny clears storage and blocks booking snapshot', () {
      coordinator.captureLanding(
        uri: Uri.parse('https://trider.taxi/?utm_source=google&utm_medium=cpc'),
        analyticsGranted: true,
        analyticsDenied: false,
      );
      coordinator.onAnalyticsDenied();

      expect(storage.read(MarketingAttributionService.firstTouchKey), isNull);
      expect(coordinator.snapshotForBooking(), isNull);
    });

    test('last touch updates without overwriting first touch', () {
      coordinator.captureLanding(
        uri: Uri.parse(
          'https://trider.taxi/?utm_source=naver_blog&utm_medium=organic',
        ),
        analyticsGranted: true,
        analyticsDenied: false,
        now: DateTime.utc(2026, 9, 2),
      );
      coordinator.captureLanding(
        uri: Uri.parse(
          'https://trider.taxi/?utm_source=facebook&utm_medium=paid',
        ),
        analyticsGranted: true,
        analyticsDenied: false,
        now: DateTime.utc(2026, 9, 3),
      );

      final snapshot = coordinator.snapshotForBooking(
        now: DateTime.utc(2026, 9, 3),
      );
      expect(snapshot?.firstTouch?.source, 'naver_blog');
      expect(snapshot?.lastTouch?.source, 'facebook');
    });
  });
}
