import 'booking_wizard_steps.dart';
import 'booking_wizard_state.dart';
import 'location_option.dart';
import 'service_type_option.dart';

class BookingWizardRouteArgs {
  const BookingWizardRouteArgs({
    required this.serviceType,
    this.freshEntry = false,
    this.returnSeed,
    this.origin,
    this.destination,
    this.initialStep = BookingWizardSteps.schedule,
  });

  final BookingWizardState? returnSeed;
  final bool freshEntry;
  final BookingServiceType serviceType;
  final LocationOption? origin;
  final LocationOption? destination;
  final int initialStep;

  bool get hasCompleteRoute => origin != null && destination != null;
}
