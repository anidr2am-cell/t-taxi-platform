import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import '../../../config/app_config.dart';

class AdminDispatchApiException implements Exception {
  const AdminDispatchApiException(
    this.message, {
    this.errorCode,
    this.errors = const [],
  });

  final String message;
  final String? errorCode;
  final List<AdminDispatchApiErrorDetail> errors;

  @override
  String toString() => message;
}

class AdminDispatchApiErrorDetail {
  const AdminDispatchApiErrorDetail({
    required this.field,
    this.type,
    this.source,
    this.message,
  });

  final String field;
  final String? type;
  final String? source;
  final String? message;

  factory AdminDispatchApiErrorDetail.fromJson(Map<String, dynamic> json) {
    return AdminDispatchApiErrorDetail(
      field: json['field'] as String? ?? '',
      type: json['type'] as String?,
      source: json['source'] as String?,
      message: json['message'] as String?,
    );
  }
}

class AdminDispatchApiService {
  const AdminDispatchApiService({http.Client? client, String? baseUrl})
    : _client = client,
      _baseUrl = baseUrl;

  static const _tokenKey = 'admin_access_token';
  final http.Client? _client;
  final String? _baseUrl;

  String get _base => '${_baseUrl ?? AppConfig.apiBaseUrl}/api/v1';

  Future<Map<String,dynamic>> previewFlightDeparture(String number,String date) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/flight-departure/preview',body:{'flightDate':date}) as Map);
  Future<void> confirmFlightDeparture(String number,String date,String scheduledAt) async {await _request('POST','/admin/bookings/$number/flight-departure/confirm',body:{'flightDate':date,'scheduledAt':scheduledAt});}
  Future<Map<String, dynamic>> getStatistics(String from, String to) async {
    final result = await _request(
      'GET', '/admin/statistics', query: {'from': from, 'to': to},
    );
    return Map<String, dynamic>.from(result as Map);
  }

  Future<String?> getSavedToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_tokenKey);
  }

  Future<void> logout() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
  }

  Future<void> login({required String email, required String password}) async {
    final response = await http.post(
      Uri.parse('$_base/auth/login'),
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: jsonEncode({'email': email, 'password': password}),
    );
    final decoded = jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode >= 400) {
      throw AdminDispatchApiException(
        decoded['message'] as String? ?? 'Login failed',
      );
    }
    final data = Map<String, dynamic>.from(decoded['data'] as Map);
    final user = Map<String, dynamic>.from(data['user'] as Map);
    final role = user['role'] as String?;
    if (role != 'ADMIN' && role != 'SUPER_ADMIN') {
      throw const AdminDispatchApiException('Admin account required');
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, data['accessToken'] as String);
  }

  Future<List<String>> unreadArrivals() async {
    final result=await _request('GET','/admin/arrival-alerts') as Map;
    return [for(final row in result['alerts'] as List) row['number'] as String];
  }

  Future<Map<String,dynamic>> getBookingEmailState(String n) async => Map<String,dynamic>.from(await _request('GET','/admin/bookings/$n/booking-email') as Map);
  Future<Map<String,dynamic>> previewBookingEmail(String n,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$n/booking-email/preview',body:body) as Map);
  Future<Map<String,dynamic>> sendBookingEmail(String n,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$n/booking-email/send',body:body) as Map);
  Future<Map<String,dynamic>> decideDriverCollection(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/driver-collection',body:body) as Map);
  Future<Map<String,dynamic>> confirmCustomerPayment(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/customer-payment/confirm',body:body) as Map);
  Future<Map<String,dynamic>> getInvoiceEmailState(String number) async => Map<String,dynamic>.from(await _request('GET','/admin/bookings/$number/invoice-email') as Map);
  Future<Map<String,dynamic>> previewInvoiceEmail(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/invoice-email/preview',body:body) as Map);
  Future<Map<String,dynamic>> sendInvoiceEmail(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/invoice-email/send',body:body) as Map);
  Future<Map<String,dynamic>> getReceiptEmailState(String number) async => Map<String,dynamic>.from(await _request('GET','/admin/bookings/$number/receipt-email') as Map);
  Future<Map<String,dynamic>> previewReceiptEmail(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/receipt-email/preview',body:body) as Map);
  Future<Map<String,dynamic>> sendReceiptEmail(String number,Map<String,dynamic> body) async => Map<String,dynamic>.from(await _request('POST','/admin/bookings/$number/receipt-email/send',body:body) as Map);

  Future<Map<String, dynamic>> getReviewRequest(String bookingNumber) async =>
      Map<String, dynamic>.from(
        await _request('GET', '/admin/bookings/$bookingNumber/review-request')
            as Map,
      );

  Future<Map<String, dynamic>> recordReviewRequest(
    String bookingNumber,
    Map<String, dynamic> body,
  ) async => Map<String, dynamic>.from(
    await _request(
          'POST',
          '/admin/bookings/$bookingNumber/review-request',
          body: body,
        )
        as Map,
  );

  Future<dynamic> _request(
    String method,
    String path, {
    Map<String, String>? query,
    Map<String, dynamic>? body,
  }) async {
    final token = await getSavedToken();
    if (token == null || token.isEmpty) {
      throw const AdminDispatchApiException('Please log in');
    }

    final uri = Uri.parse('$_base$path').replace(queryParameters: query);
    final headers = {
      'Accept': 'application/json',
      'Authorization': 'Bearer $token',
      if (body != null) 'Content-Type': 'application/json',
    };

    final client = _client;
    final encodedBody = body != null ? jsonEncode(body) : null;
    Future<http.Response> sendRequest() {
      switch (method) {
        case 'GET':
          return client == null
              ? http.get(uri, headers: headers)
              : client.get(uri, headers: headers);
        case 'PATCH':
          return client == null
              ? http.patch(uri, headers: headers, body: encodedBody)
              : client.patch(uri, headers: headers, body: encodedBody);
        default:
          return client == null
              ? http.post(uri, headers: headers, body: encodedBody ?? '{}')
              : client.post(uri, headers: headers, body: encodedBody ?? '{}');
      }
    }

    final response = await sendRequest();

    final decoded = jsonDecode(response.body);
    if (response.statusCode >= 400) {
      if (response.statusCode == 401) await logout();
      final message = decoded is Map
          ? decoded['message'] as String? ?? 'Request failed'
          : 'Request failed';
      final errors = decoded is Map && decoded['errors'] is List
          ? (decoded['errors'] as List)
                .whereType<Map>()
                .map(
                  (item) => AdminDispatchApiErrorDetail.fromJson(
                    Map<String, dynamic>.from(item),
                  ),
                )
                .toList(growable: false)
          : const <AdminDispatchApiErrorDetail>[];
      throw AdminDispatchApiException(
        message,
        errorCode: decoded is Map ? decoded['error_code'] as String? : null,
        errors: errors,
      );
    }

    if (decoded is Map && decoded.containsKey('data')) {
      return decoded['data'];
    }
    return decoded;
  }

  Future<Map<String, dynamic>> listBookings({
    String? view,
    String? search,
    String? status,
    String? assignmentState,
    String? serviceDateFrom,
    String? serviceDateTo,
    String? serviceType,
    String? origin,
    String? destination,
    String? settlementStatus,
    bool? reviewRequestsOnly,
    bool? lowRating,
    bool? unassigned,
    bool? hasInquiry,
    bool? archived,
    int page = 1,
    int limit = 20,
  }) async {
    final query = <String, String>{'page': '$page', 'limit': '$limit'};
    if (view != null && view.isNotEmpty) query['view'] = view;
    if (search != null && search.isNotEmpty) query['search'] = search;
    if (status != null && status.isNotEmpty) query['status'] = status;
    if (assignmentState != null && assignmentState.isNotEmpty) {
      query['assignmentState'] = assignmentState;
    }
    if (serviceDateFrom != null && serviceDateFrom.isNotEmpty) {
      query['serviceDateFrom'] = serviceDateFrom;
    }
    if (serviceDateTo != null && serviceDateTo.isNotEmpty) {
      query['serviceDateTo'] = serviceDateTo;
    }
    if (serviceType != null && serviceType.isNotEmpty) {
      query['serviceType'] = serviceType;
    }
    if (origin != null && origin.isNotEmpty) query['origin'] = origin;
    if (destination != null && destination.isNotEmpty) {
      query['destination'] = destination;
    }
    if (settlementStatus != null && settlementStatus.isNotEmpty) {
      query['settlementStatus'] = settlementStatus;
    }
    if (reviewRequestsOnly == true) query['reviewRequestsOnly'] = 'true';
    if (lowRating == true) query['lowRating'] = 'true';
    if (unassigned == true) query['unassigned'] = 'true';
    if (hasInquiry == true) query['hasInquiry'] = 'true';
    if (archived == true) query['archived'] = 'true';
    final data = await _request('GET', '/admin/bookings', query: query);
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getBookingsSummary() async {
    final data = await _request('GET', '/admin/bookings/summary');
    return Map<String, dynamic>.from(data as Map);
  }

  static dynamic _deepNormalizeJson(dynamic value) {
    if (value is Map) {
      return Map<String, dynamic>.from(
        value.map(
          (key, nested) => MapEntry(key.toString(), _deepNormalizeJson(nested)),
        ),
      );
    }
    if (value is List) {
      return value.map(_deepNormalizeJson).toList(growable: false);
    }
    return value;
  }

  Future<Map<String, dynamic>> getBookingDetail(String bookingNumber) async {
    final data = await _request('GET', '/admin/bookings/$bookingNumber');
    if (data is! Map) {
      throw AdminDispatchApiException('Invalid booking detail response');
    }
    return Map<String, dynamic>.from(_deepNormalizeJson(data) as Map);
  }

  Future<Map<String, dynamic>> listBookingNotes(
    String bookingNumber, {
    int page = 1,
    int limit = 20,
  }) async {
    final data = await _request(
      'GET',
      '/admin/bookings/$bookingNumber/notes',
      query: {'page': '$page', 'limit': '$limit'},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> addBookingNote(
    String bookingNumber,
    String text,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/notes',
      body: {'text': text},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> processNoShow(
    String bookingNumber, {
    required num penaltyAmount,
    required String reason,
    String? memo,
  }) async {
    final body = <String, dynamic>{
      'penaltyAmount': penaltyAmount,
      'reason': reason,
    };
    if (memo != null && memo.isNotEmpty) {
      body['memo'] = memo;
    }
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/no-show',
      body: body,
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<List<Map<String,dynamic>>> directory() async {
    final data=await _request('GET','/admin/drivers/directory');
    return (data as List).map((d)=>Map<String,dynamic>.from(d as Map)).toList();
  }

  Future<void> saveLabels(int id,String alias,String chat) async {
    await _request('PATCH','/admin/drivers/$id/labels',body:{'adminAlias':alias,'messengerName':chat});
  }

  Future<Map<String, dynamic>> getDriverDetail(int id) async =>
      Map<String, dynamic>.from(await _request('GET', '/admin/drivers/$id') as Map);

  Future<List<dynamic>> getCustomerBriefPhotos(String number) async =>
      List<dynamic>.from(await _request('GET', '/admin/bookings/$number/customer-brief/photos') as List);

  Future<Uint8List> getCustomerBriefPhoto(String number, int fileId) async {
    final token = await getSavedToken();
    if (token == null || token.isEmpty) throw const AdminDispatchApiException('Unauthorized');
    final uri = Uri.parse('$_base/admin/bookings/$number/customer-brief/photos/$fileId');
    final headers = {'Authorization': 'Bearer $token'};
    final response = await (_client == null ? http.get(uri, headers: headers) : _client.get(uri, headers: headers));
    if (response.statusCode != 200 || !(response.headers['content-type'] ?? '').startsWith('image/')) {
      throw const AdminDispatchApiException('Photo unavailable');
    }
    return response.bodyBytes;
  }

  Future<List<dynamic>> listDrivers({
    bool? archived,
    String? bookingNumber,
  }) async {
    final query = <String, String>{};
    if (archived == true) query['archived'] = 'true';
    final booking = bookingNumber?.trim();
    if (booking != null && booking.isNotEmpty) {
      query['bookingNumber'] = booking;
    }
    final data = await _request('GET', '/admin/drivers', query: query);
    if (data is List) return data;
    if (data is Map) return data['items'] as List<dynamic>? ?? [];
    return [];
  }

  Future<Map<String, dynamic>> archiveDrivers(List<int> driverIds) async {
    final data = await _request(
      'POST',
      '/admin/drivers/archive',
      body: {'driverIds': driverIds},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> restoreDriver(int driverId) async {
    final data = await _request('POST', '/admin/drivers/$driverId/restore');
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getDriverSuspensionPreview(int driverId) async {
    final data = await _request(
      'GET',
      '/admin/drivers/$driverId/suspension-preview',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<List<dynamic>> getDriverSuspensionHistory(int driverId) async {
    final data = await _request(
      'GET',
      '/admin/drivers/$driverId/suspension-history',
    );
    return List<dynamic>.from(data as List);
  }

  Future<Map<String, dynamic>> suspendDriver(
    int driverId,
    String reason,
  ) async {
    final data = await _request(
      'POST',
      '/admin/drivers/$driverId/suspend',
      body: {'reason': reason},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> unsuspendDriver(
    int driverId,
    String reason,
  ) async {
    final data = await _request(
      'POST',
      '/admin/drivers/$driverId/unsuspend',
      body: {'reason': reason},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getDriverDeletionPreview(int driverId) async {
    final data = await _request(
      'GET',
      '/admin/drivers/$driverId/deletion-preview',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<void> deleteDriver(int driverId, String reason) async {
    await _request('POST', '/admin/drivers/$driverId/delete', body: {'reason': reason});
  }

  Future<Map<String, dynamic>> uploadVehicleMedia(
    int driverId, int vehicleId, {
    required Map<String, String> fields,
    required List<http.MultipartFile> files,
  }) async {
    final token = await getSavedToken();
    if (token == null || token.isEmpty) {
      throw const AdminDispatchApiException('Unauthorized');
    }
    final request = http.MultipartRequest(
      'POST', Uri.parse('$_base/admin/drivers/$driverId/vehicles/$vehicleId/media'),
    )
      ..headers['Authorization'] = 'Bearer $token'
      ..fields.addAll(fields)
      ..files.addAll(files);
    final response = await http.Response.fromStream(
      await (_client?.send(request) ?? request.send()),
    );
    if (response.statusCode >= 400) {
      throw AdminDispatchApiException('Upload failed', errorCode: response.statusCode.toString());
    }
    final json = jsonDecode(utf8.decode(response.bodyBytes)) as Map;
    return Map<String, dynamic>.from(json['data']['insurance'] as Map);
  }

  Future<List<dynamic>> getDriverVehicleMedia(int driverId, int vehicleId) async =>
      List<dynamic>.from(await _request('GET', '/admin/drivers/$driverId/vehicles/$vehicleId/media') as List);

  Future<Uint8List> getDriverVehicleMediaBytes(int driverId, int vehicleId, int fileId) async {
    final token = await getSavedToken();
    if (token == null || token.isEmpty) throw const AdminDispatchApiException('Unauthorized');
    final uri = Uri.parse('$_base/admin/drivers/$driverId/vehicles/$vehicleId/media/$fileId');
    final headers = {'Authorization': 'Bearer $token'};
    final response = await (_client == null ? http.get(uri, headers: headers) : _client.get(uri, headers: headers));
    final mime = response.headers['content-type'] ?? '';
    if (response.statusCode != 200 || !(mime.startsWith('image/') || mime.startsWith('application/pdf'))) {
      throw const AdminDispatchApiException('File unavailable');
    }
    return response.bodyBytes;
  }

  Future<Map<String, dynamic>> updateDriverInsurance(int driverId, int vehicleId, String? expiresOn) async =>
      Map<String, dynamic>.from(await _request('PATCH', '/admin/drivers/$driverId/vehicles/$vehicleId/insurance',
        body: {'expiresOn': expiresOn}) as Map);

  Future<Map<String, dynamic>> assignDriver(
    String bookingNumber,
    int driverId,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/assign-driver',
      body: {'driverId': driverId},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> verifyContactConnection(
    String bookingNumber,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/contact/verify',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> retryContactDispatch(
    String bookingNumber,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/contact/dispatch-retry',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> reassignDriver(
    String bookingNumber,
    int driverId,
    String reason,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/reassign-driver',
      body: {'driverId': driverId, 'reason': reason},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> unassignDriver(
    String bookingNumber,
    String reason,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/unassign-driver',
      body: {'reason': reason},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> completeTrip(String bookingNumber) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/complete-trip',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> getDriverCandidates(String bookingNumber) async {
    final data = await _request(
      'GET',
      '/admin/bookings/$bookingNumber/driver-candidates',
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> autoAssignDriver(
    String bookingNumber, {
    int? driverId,
    bool useTopCandidate = false,
    int? expectedAssignmentVersion,
  }) async {
    final body = <String, dynamic>{};
    if (driverId != null) body['driverId'] = driverId;
    if (useTopCandidate) body['useTopCandidate'] = true;
    if (expectedAssignmentVersion != null) {
      body['expectedAssignmentVersion'] = expectedAssignmentVersion;
    }
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/auto-assign',
      body: body,
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> reissueQr(
    String bookingNumber,
    String type,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/qr/reissue',
      body: {'type': type},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> archiveBookings(
    List<String> bookingNumbers,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/archive',
      body: {'bookingNumbers': bookingNumbers},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> restoreBookings(
    List<String> bookingNumbers,
  ) async {
    final data = await _request(
      'POST',
      '/admin/bookings/restore',
      body: {'bookingNumbers': bookingNumbers},
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> createManualBooking({
    Map<String, dynamic>? golf,
    required Map<String, dynamic> origin,
    required Map<String, dynamic> destination,
    required String scheduledPickupAt,
    required String vehicleTypeCode,
    required int payoutAmount,
    Map<String,dynamic>? marginNote,
    int? customerChargeAmount,
    required String paymentCollection,
    required Map<String, dynamic> customer,
    String? memo,
    Map<String, dynamic>? passengers,
    Map<String, dynamic>? luggage,
    String? serviceTypeCode,
    bool nameSign = false,
    String? nameSignText,
    bool preferFemaleDriver = false,
    String? originAirportIata,
    Map<String, dynamic>? transfer,
    int? driverId,
  }) async {
    final body = <String, dynamic>{
      if (golf != null) 'golf': golf,
      'origin': origin,
      'destination': destination,
      'scheduledPickupAt': scheduledPickupAt,
      'vehicleTypeCode': vehicleTypeCode,
      'payoutAmount': payoutAmount,
      'paymentCollection': paymentCollection,
      'customer': customer,
      'nameSign': nameSign,
      if (nameSign && nameSignText != null && nameSignText.isNotEmpty)
        'nameSignText': nameSignText,
      if (marginNote != null) 'marginNote':marginNote,
      if (customerChargeAmount != null)
        'customerChargeAmount': customerChargeAmount,
      if (memo != null && memo.isNotEmpty) 'memo': memo,
      if (passengers != null) 'passengers': passengers,
      if (luggage != null) 'luggage': luggage,
      if (serviceTypeCode != null) 'serviceTypeCode': serviceTypeCode,
      'preferFemaleDriver': preferFemaleDriver,
      if (originAirportIata != null && originAirportIata.isNotEmpty)
        'originAirportIata': originAirportIata,
      if (transfer != null) 'transfer': transfer,
      if (driverId != null) 'driverId': driverId,
    };
    final data = await _request('POST', '/admin/bookings/manual', body: body);
    return Map<String, dynamic>.from(data as Map);
  }

  Future<Map<String, dynamic>> updateManualBooking(
    String bookingNumber, {
    bool? preserveFareConfirmed,
    required Map<String, dynamic> origin,
    required Map<String, dynamic> destination,
    required String scheduledPickupAt,
    required String vehicleTypeCode,
    int? payoutAmount,
    Map<String,dynamic>? marginNote,
    int? customerChargeAmount,
    String? paymentCollection,
    required Map<String, dynamic> customer,
    String? memo,
    Map<String, dynamic>? passengers,
    Map<String, dynamic>? luggage,
    String? serviceTypeCode,
    bool? nameSign,
    String? nameSignText,
    bool? preferFemaleDriver,
    String? originAirportIata,
    Map<String, dynamic>? transfer,
  }) async {
    final payload = <String, dynamic>{
      if (preserveFareConfirmed != null)
        'preserveFareConfirmed': preserveFareConfirmed,
      'origin': origin,
      'destination': destination,
      'scheduledPickupAt': scheduledPickupAt,
      'vehicleTypeCode': vehicleTypeCode,
      if (payoutAmount != null)'payoutAmount': payoutAmount,
      if (paymentCollection != null)'paymentCollection': paymentCollection,
      'customer': customer,
      if (nameSign != null)'nameSign': nameSign,
      if (nameSignText != null && nameSignText.isNotEmpty)
        'nameSignText': nameSignText,
      if (marginNote != null) 'marginNote':marginNote,
      if (customerChargeAmount != null)
        'customerChargeAmount': customerChargeAmount,
       if (memo != null) 'memo': memo,
      if (passengers != null) 'passengers': passengers,
      if (luggage != null) 'luggage': luggage,
      if (serviceTypeCode != null) 'serviceTypeCode': serviceTypeCode,
      if (preferFemaleDriver != null)'preferFemaleDriver': preferFemaleDriver,
      if (originAirportIata != null && originAirportIata.isNotEmpty)
        'originAirportIata': originAirportIata,
      if (transfer != null) 'transfer': transfer,
    };
    final data = await _request(
      'PATCH',
      '/admin/bookings/$bookingNumber/manual',
      body: payload,
    );
    return Map<String, dynamic>.from(data as Map);
  }

  Future<void> cancelWithReason(
    String number,
    String source,
    String reason,
    String memo,
  ) async {
    await _request(
      'POST',
      '/admin/bookings/$number/cancel',
      body: {
        'source': source,
        'reason': reason,
        if (memo.isNotEmpty) 'memo': memo,
      },
    );
  }

  Future<Map<String, dynamic>> cancelManualBooking(
    String bookingNumber, {
    String? reason,
    String? memo,
  }) async {
    final body = <String, dynamic>{};
    if (reason != null && reason.isNotEmpty) body['reason'] = reason;
    if (memo != null && memo.isNotEmpty) body['memo'] = memo;
    final data = await _request(
      'POST',
      '/admin/bookings/$bookingNumber/manual/cancel',
      body: body,
    );
    return Map<String, dynamic>.from(data as Map);
  }
}
