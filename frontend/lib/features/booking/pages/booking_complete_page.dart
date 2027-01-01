import '../widgets/return_trip_card.dart';
import 'package:flutter/material.dart';
import '../../../l10n/app_localizations.dart';
import '../../../theme/app_tokens.dart';
import '../../../utils/clipboard_writer.dart';
import '../../../widgets/app_ui.dart';
import '../models/booking_complete_review.dart';
import '../models/booking_create_result.dart';
import '../models/guest_booking_lookup_result.dart';
import '../models/location_option.dart';
import '../services/guest_booking_lookup_service.dart';
import '../utils/booking_status_display.dart';
import '../utils/customer_booking_format.dart';
import '../utils/location_display.dart';
import '../widgets/booking_complete_review_section.dart';
import '../widgets/booking_review_form.dart';
import '../widgets/booking_notification_section.dart';
import '../widgets/booking_messenger_handoff_section.dart';
import '../widgets/customer_payment_instructions_card.dart';
import '../widgets/airport_meeting_guide_card.dart';
import '../widgets/golf_consultation_card.dart';
import '../widgets/gate_arrival_action.dart';
import '../widgets/guest_booking_cancel_section.dart';
import '../../auth/controllers/auth_controller.dart';
import '../../auth/models/social_login_return_context.dart';
import '../../auth/services/auth_token_storage.dart';
import '../../auth/widgets/booking_social_login_section.dart';
import 'guest_booking_lookup_page.dart';

class BookingCompletePage extends StatefulWidget {
  final BookingCreateResult result;
  final String serviceLabel;
  final LocationOption? origin;
  final LocationOption? destination;
  final BookingCompleteReview? review;
  final Future<DropoffQrIssueResult> Function()? issueDropoffQr;
  final String? serviceTypeCode;
  final String? originAirportCode;
  final bool nameSignRequested;
  final AirportMeetingVehicleInfo? meetingVehicleInfo;
  final String? customerPhone;
  final String? scheduledPickupAt;
  final String? selectedVehicle;
  final bool enableCustomerTools;
  final GuestBookingLookupService? lookupService;
  final bool contactReload;
  final bool hasFare;
  final AuthController? authController;
  final AuthTokenStorage? tokenStorage;

  const BookingCompletePage({
    super.key,
    required this.result,
    required this.serviceLabel,
    required this.origin,
    required this.destination,
    this.review,
    this.issueDropoffQr,
    this.serviceTypeCode,
    this.originAirportCode,
    this.nameSignRequested = false,
    this.meetingVehicleInfo,
    this.customerPhone,
    this.scheduledPickupAt,
    this.selectedVehicle,
    this.enableCustomerTools = false,
    this.lookupService,
    this.contactReload = false,
    this.hasFare = true,
    this.authController,
    this.tokenStorage,
  });

  @override
  State<BookingCompletePage> createState() => _BookingCompletePageState();
}

class _BookingCompletePageState extends State<BookingCompletePage> {
  late String _status;
  late bool _canCancel;
  String? _cancellationDeadline;
  String? _cancellationBlockedReason;
  late final AuthTokenStorage _tokenStorage =
      widget.tokenStorage ?? AuthTokenStorage();
  String? _customerAccessToken;

  @override
  void initState() {
    super.initState();
    _status = widget.result.status;
    _canCancel = widget.result.canCancel;
    _cancellationDeadline = widget.result.cancellationDeadline;
    _cancellationBlockedReason = widget.result.cancellationBlockedReason;
    BookingReviewApi().persistGuestToken(
      widget.result.bookingNumber,
      widget.result.guestAccessToken,
    );
    _loadCustomerAccessToken();
    widget.authController?.addListener(_handleAuthSessionChange);
    _persistGuestLookup();
  }

  @override
  void dispose() {
    widget.authController?.removeListener(_handleAuthSessionChange);
    super.dispose();
  }

  Future<void> _loadCustomerAccessToken() async {
    final session = await _tokenStorage.loadSession();
    if (!mounted) return;
    setState(() => _customerAccessToken = session?.accessToken);
  }

  void _handleAuthSessionChange() {
    if (widget.authController?.isLoggedIn == true) {
      _loadCustomerAccessToken();
    } else {
      setState(() => _customerAccessToken = null);
    }
  }

  bool get _hasGuestToken =>
      widget.result.guestAccessToken?.trim().isNotEmpty == true;

  bool get _useCustomerAuth => _customerAccessToken?.trim().isNotEmpty == true;

  bool get _hasBookingCustomerAuth => _hasGuestToken || _useCustomerAuth;

  Future<void> _persistGuestLookup() async {
    final phone = widget.customerPhone?.trim();
    final token = widget.result.guestAccessToken;
    if (phone == null || phone.isEmpty || token == null || token.isEmpty) {
      return;
    }
    final summary = GuestBookingLookupResult.fromCreateSummary(
      bookingId: widget.result.bookingId,
      bookingNumber: widget.result.bookingNumber,
      status: _status,
      totalAmount: widget.result.totalAmount,
      currency: widget.result.currency,
      paymentMethod: widget.result.paymentMethod,
      guestAccessToken: token,
      customerPhone: phone,
      serviceTypeName: widget.serviceLabel,
      originName: _locationStoredName(widget.origin),
      originAddress: _locationStoredAddress(widget.origin),
      destinationName: _locationStoredName(widget.destination),
      destinationAddress: _locationStoredAddress(widget.destination),
      serviceTypeCode: widget.serviceTypeCode,
      originAirportCode: widget.originAirportCode,
      nameSignRequested: widget.nameSignRequested,
      canCancel: _canCancel,
      cancellationDeadline: _cancellationDeadline,
      cancellationBlockedReason: _cancellationBlockedReason,
      scheduledPickupAt: widget.scheduledPickupAt,
    );
    await (widget.lookupService ?? GuestBookingLookupService())
        .persistFromCreateSummary(summary);
  }

  GuestBookingLookupResult get _cancelBookingView {
    return GuestBookingLookupResult.fromCreateSummary(
      bookingId: widget.result.bookingId,
      bookingNumber: widget.result.bookingNumber,
      status: _status,
      totalAmount: widget.result.totalAmount,
      currency: widget.result.currency,
      paymentMethod: widget.result.paymentMethod,
      guestAccessToken: widget.result.guestAccessToken ?? '',
      customerPhone: widget.customerPhone ?? '',
      serviceTypeName: widget.serviceLabel,
      originName: _locationStoredName(widget.origin),
      originAddress: _locationStoredAddress(widget.origin),
      destinationName: _locationStoredName(widget.destination),
      destinationAddress: _locationStoredAddress(widget.destination),
      serviceTypeCode: widget.serviceTypeCode,
      originAirportCode: widget.originAirportCode,
      nameSignRequested: widget.nameSignRequested,
      canCancel: _canCancel,
      cancellationDeadline: _cancellationDeadline,
      cancellationBlockedReason: _cancellationBlockedReason,
      scheduledPickupAt: widget.scheduledPickupAt,
    );
  }

  void _openBookingLookup() {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => GuestBookingLookupPage(
          lookupService: widget.lookupService,
          enableCustomerTools: widget.enableCustomerTools,
        ),
      ),
    );
  }

  bool get _isCompleted => _status == 'COMPLETED';

  bool get _canShowNotifications =>
      widget.enableCustomerTools &&
      widget.result.bookingId != null &&
      _hasBookingCustomerAuth;

  bool get _canShowReviewForm =>
      widget.enableCustomerTools &&
      const ['SETTLEMENT_PENDING', 'COMPLETED'].contains(_status) &&
      _hasBookingCustomerAuth;

  bool get _canShowCancel => _hasBookingCustomerAuth;

  Future<void> _copyBookingNumber() async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = context.l10n;
    try {
      await writeClipboardText(widget.result.bookingNumber);
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(content: Text(l10n.t('booking_number_copied'))),
      );
    } catch (_) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(content: Text(l10n.t('booking_number_copy_failed'))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = context.l10n;
    final result = widget.result;
    final kakaoReturnContext = SocialLoginReturnContext.fromBookingComplete(
      result: result,
      serviceLabel: widget.serviceLabel,
      origin: widget.origin,
      destination: widget.destination,
      serviceTypeCode: widget.serviceTypeCode,
      originAirportCode: widget.originAirportCode,
      nameSignRequested: widget.nameSignRequested,
      customerPhone: widget.customerPhone,
      scheduledPickupAt: widget.scheduledPickupAt,
      selectedVehicle: widget.selectedVehicle,
      enableCustomerTools: widget.enableCustomerTools,
    );
    final lineReturnContext =
        SocialLoginReturnContext.fromBookingCompleteForLine(
          result: result,
          serviceLabel: widget.serviceLabel,
          origin: widget.origin,
          destination: widget.destination,
          serviceTypeCode: widget.serviceTypeCode,
          originAirportCode: widget.originAirportCode,
          nameSignRequested: widget.nameSignRequested,
          customerPhone: widget.customerPhone,
          scheduledPickupAt: widget.scheduledPickupAt,
          selectedVehicle: widget.selectedVehicle,
          enableCustomerTools: widget.enableCustomerTools,
        );

    final contacted = const {
      'CONFIRM_REQUESTED',
      'VERIFIED',
    }.contains(result.contactStatus);
    final reentry = contacted && widget.contactReload;
    final waiting =
        result.contactStatus != 'VERIFIED' &&
        const {'PENDING', 'OPEN', 'REQUESTED'}.contains(_status);
    return Scaffold(
      backgroundColor: const Color(0xfff3f8ff),
      appBar: reentry
          ? AppBar(
              backgroundColor: Colors.white,
              foregroundColor: AppTokens.textPrimary,
              title: Image.asset(
                'assets/images/logo.png',
                width: 88,
                height: 32,
                fit: BoxFit.contain,
                semanticLabel: 'T-Rider',
              ),
            )
          : AppBar(
              title: Text(l10n.t(waiting ? 'ux_received' : 'booking_complete')),
            ),
      body: AppUi.centeredContent(
        child: SingleChildScrollView(
          padding: AppUi.pagePadding(context),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (reentry)
                AppUi.surfaceCard(
                  backgroundColor: const Color(0xffe7f4ff),
                  child: Column(
                    children: [
                      if (result.contactChannel != null)
                        Text(
                          result.contactChannel == 'KAKAO'
                              ? 'KakaoTalk'
                              : result.contactChannel!,
                        ),
                      Text(
                        waiting
                            ? l10n.t('ux_wait_confirmation')
                            : BookingStatusDisplay.label(l10n, _status),
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      Text(
                        l10n.t('booking_trust_message'),
                        textAlign: TextAlign.center,
                      ),
                    ],
                  ),
                )
              else
                _SuccessHero(l10n: l10n, waiting: waiting),
              if (result.contactStatus == 'CONFIRM_REQUESTED') ...[
                const SizedBox(height: AppTokens.spaceMd),
                AppUi.surfaceCard(
                  child: Text(
                    l10n.t('contact_connect_sent_complete_notice'),
                    key: const Key('contact-sent-complete-notice'),
                  ),
                ),
              ],
              const SizedBox(height: AppTokens.spaceLg),
              _BookingNumberCard(
                bookingNumber: result.bookingNumber,
                statusLabel: BookingStatusDisplay.label(l10n, _status),
                pickupDateTime: CustomerBookingFormat.pickupDateTime(
                  l10n,
                  widget.scheduledPickupAt,
                ),
                origin: widget.origin,
                destination: widget.destination,
                vehicle: widget.selectedVehicle,
                serviceLabel: widget.serviceLabel,
                total: CustomerBookingFormat.money(
                  result.totalAmount,
                  result.currency,
                ),
                paymentLabel: CustomerBookingFormat.paymentMethod(
                  l10n,
                  result.paymentMethod,
                ),
                nextAction: BookingStatusDisplay.customerGuidance(
                  l10n,
                  _status,
                ),
                l10n: l10n,
                onCopy: _copyBookingNumber,
                contactReload: reentry,
                hasFare: widget.hasFare,
                handoff: contacted
                    ? const SizedBox.shrink()
                    : BookingMessengerHandoffSection(
                        bookingNumber: result.bookingNumber,
                        numberShown: true,
                        contactChannel: result.contactChannel,
                      ),
                statusTone: AppUi.toneForBookingStatus(_status),
              ),
              const SizedBox(height: AppTokens.spaceMd),
              CustomerPaymentInstructionsCard(
                paymentMethod: result.paymentMethod,
                paymentCurrency:
                    result.paymentCurrency ?? widget.review?.paymentCurrency,
                instructions: result.paymentInstructions,
              ),
              const SizedBox(height: AppTokens.spaceMd),
              AppUi.primaryButton(
                label: l10n.t('booking_complete_track_cta'),
                icon: Icons.search,
                onPressed: _openBookingLookup,
              ),

              if (widget.nameSignRequested &&
                  widget.serviceTypeCode == 'AIRPORT_PICKUP' &&
                  widget.originAirportCode == 'BKK')
                AppUi.surfaceCard(child: Text(l10n.t('bkk_arrivals_sign'))),
              ReturnTripCard(
                service: widget.serviceTypeCode,
                status: _status,
                number: result.bookingNumber,
                guest: result.guestAccessToken ?? "",
                customer: _customerAccessToken,
              ),
              if (AirportMeetingGuideCard.shouldShow(
                serviceTypeCode: widget.serviceTypeCode,
                originAirportCode: widget.originAirportCode,
              )) ...[
                const SizedBox(height: AppTokens.spaceMd),
                AirportMeetingGuideCard(
                  serviceTypeCode: widget.serviceTypeCode,
                  originAirportCode: widget.originAirportCode,
                  nameSignRequested: widget.nameSignRequested,
                  arrivalAction: GateArrivalAction(
 nameSign: widget.nameSignRequested,
                    bookingNumber: widget.result.bookingNumber,
                    guestToken: widget.result.guestAccessToken,
                    customerToken: _customerAccessToken,
                  ),
                  vehicleInfo: widget.meetingVehicleInfo,
                ),
              ],
              if (_canShowCancel) ...[
                const SizedBox(height: AppTokens.spaceMd),
                GuestBookingCancelSection(
                  booking: _cancelBookingView,
                  lookupService: widget.lookupService,
                  customerAccessToken: _customerAccessToken,
                  tokenStorage: _tokenStorage,
                  onCancelled: (updated) {
                    setState(() {
                      _status = updated.status;
                      _canCancel = updated.canCancel;
                      _cancellationDeadline = updated.cancellationDeadline;
                      _cancellationBlockedReason =
                          updated.cancellationBlockedReason;
                    });
                  },
                ),
              ],
              const SizedBox(height: AppTokens.spaceMd),
              if (widget.review != null) ...[
                const SizedBox(height: AppTokens.spaceMd),
                BookingCompleteReviewSection(review: widget.review!),
              ],
              const SizedBox(height: AppTokens.spaceMd),
              AppUi.surfaceCard(
                backgroundColor: AppTokens.accentLight,
                child: Text(
                  l10n.t('customer_price_conditions'),
                  style: const TextStyle(
                    color: AppTokens.textSecondary,
                    height: 1.45,
                  ),
                ),
              ),
              const SizedBox(height: AppTokens.spaceLg),
              if (widget.enableCustomerTools) ...[
                if (_isCompleted) ...[
                  AppUi.surfaceCard(
                    backgroundColor: const Color(0xffe7f4ff),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.check_circle_outline,
                          color: AppTokens.success,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            l10n.t('booking_trip_completed'),
                            style: Theme.of(context).textTheme.titleSmall
                                ?.copyWith(
                                  color: AppTokens.success,
                                  fontWeight: FontWeight.w700,
                                ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppTokens.spaceMd),
                  if (_canShowNotifications) ...[
                    BookingNotificationSection(
                      bookingNumber: result.bookingNumber,
                      bookingId: result.bookingId,
                      guestAccessToken: result.guestAccessToken,
                      customerAccessToken: _customerAccessToken,
                      useCustomerPushRegistration: _useCustomerAuth,
                    ),
                    const SizedBox(height: AppTokens.spaceMd),
                  ],
                  if (_canShowReviewForm)
                    BookingReviewForm(
                      bookingNumber: result.bookingNumber,
                      guestAccessToken: result.guestAccessToken,
                      customerAccessToken: _customerAccessToken,
                      initialState: const {
                        'eligible': true,
                        'submitted': false,
                      },
                    ),
                ],
              ],
              const GolfConsultationCard(),
              BookingSocialLoginSection(
                authController: widget.authController,
                claimContext: kakaoReturnContext,
                kakaoReturnContext: kakaoReturnContext,
                lineReturnContext: lineReturnContext,
              ),
              const SizedBox(height: AppTokens.spaceLg),
              SizedBox(
                width: double.infinity,
                child: AppUi.primaryButton(
                  label: l10n.t('app_title'),
                  icon: Icons.home_outlined,
                  onPressed: () => Navigator.of(
                    context,
                  ).pushNamedAndRemoveUntil('/', (route) => false),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  String? _locationStoredName(LocationOption? location) {
    final name = location?.name?.trim();
    if (name != null && name.isNotEmpty) return name;
    return null;
  }

  String _locationStoredAddress(LocationOption? location) {
    if (location == null) return '';
    final address = location.address?.trim();
    if (address != null && address.isNotEmpty) return address;
    return location.displayName;
  }
}

class _SuccessHero extends StatelessWidget {
  const _SuccessHero({required this.l10n, required this.waiting});
  final bool waiting;

  final AppLocalizations l10n;

  @override
  Widget build(BuildContext context) {
    return AppUi.surfaceCard(
      backgroundColor: AppTokens.successLight,
      padding: const EdgeInsets.all(AppTokens.spaceLg),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppTokens.success.withValues(alpha: 0.12),
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.check_circle,
              color: AppTokens.success,
              size: 48,
            ),
          ),
          const SizedBox(height: AppTokens.spaceMd),
          Text(
            l10n.t(waiting ? 'ux_wait_confirmation' : 'booking_complete'),
            style: Theme.of(context).textTheme.titleLarge?.copyWith(
              color: AppTokens.success,
              fontWeight: FontWeight.w700,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppTokens.spaceSm),
          Text(
            l10n.t('booking_trust_message'),
            style: const TextStyle(color: AppTokens.textSecondary, height: 1.5),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

class _BookingNumberCard extends StatelessWidget {
  const _BookingNumberCard({
    required this.bookingNumber,
    required this.statusLabel,
    required this.serviceLabel,
    required this.pickupDateTime,
    required this.origin,
    required this.destination,
    required this.vehicle,
    required this.total,
    required this.paymentLabel,
    required this.nextAction,
    required this.l10n,
    required this.onCopy,
    required this.handoff,
    required this.contactReload,
    required this.hasFare,
    required this.statusTone,
  });

  final String bookingNumber;
  final String statusLabel;
  final String serviceLabel;
  final String pickupDateTime;
  final LocationOption? origin;
  final LocationOption? destination;
  final String? vehicle;
  final String total;
  final String paymentLabel;
  final String? nextAction;
  final AppLocalizations l10n;
  final Widget handoff;
  final bool contactReload;
  final bool hasFare;
  final Future<void> Function() onCopy;
  final AppStatusTone statusTone;

  @override
  Widget build(BuildContext context) {
    return AppUi.surfaceCard(
      backgroundColor: Colors.white,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            l10n.t('reservation_number'),
            style: const TextStyle(
              color: AppTokens.textSecondary,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              Expanded(
                child: SelectableText(
                  bookingNumber,
                  style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                    color: AppTokens.primaryDark,
                  ),
                ),
              ),
              IconButton(
                onPressed: onCopy,
                tooltip: l10n.t('booking_number_copy'),
                icon: const Icon(Icons.copy_outlined),
                visualDensity: VisualDensity.compact,
                constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            l10n.t('booking_number_save_notice'),
            style: TextStyle(
              color: AppTokens.primaryDark.withValues(alpha: 0.85),
              fontSize: 14,
              fontWeight: FontWeight.w600,
              height: 1.45,
            ),
          ),
          const SizedBox(height: AppTokens.spaceMd),
          if (!contactReload)
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [AppUi.statusBadge(statusLabel, tone: statusTone)],
            ),
          const SizedBox(height: AppTokens.spaceMd),
          handoff,
          const SizedBox(height: 12),
          const Divider(height: 1),
          const SizedBox(height: AppTokens.spaceMd),
          if (!contactReload) ...[
            AppUi.summaryRow(
              label: l10n.t('pickup_datetime'),
              value: pickupDateTime,
            ),
            AppUi.summaryRow(
              label: l10n.t('service_type'),
              value: serviceLabel,
            ),
            bookingLocationOptionSummaryRow(
              label: l10n.t('origin'),
              location: origin,
            ),
            bookingLocationOptionSummaryRow(
              label: l10n.t('destination'),
              location: destination,
            ),
          ],
          if (vehicle?.trim().isNotEmpty == true)
            AppUi.summaryRow(
              label: l10n.t('vehicle'),
              value: CustomerBookingFormat.vehicle(l10n, vehicle),
            ),
          if (hasFare) ...[
            AppUi.summaryRow(
              label: l10n.t('total'),
              value: total,
              emphasize: true,
            ),
            AppUi.summaryRow(
              label: l10n.t('payment_method'),
              value: paymentLabel,
            ),
          ],
          if (nextAction != null && nextAction!.trim().isNotEmpty) ...[
            const SizedBox(height: AppTokens.spaceSm),
            Text(
              nextAction!,
              style: const TextStyle(
                color: AppTokens.textSecondary,
                height: 1.45,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
