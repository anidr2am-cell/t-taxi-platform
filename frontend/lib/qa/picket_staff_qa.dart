import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../features/admin_dispatch/widgets/admin_driver_check_cards.dart';
import '../features/admin_dispatch/widgets/admin_picket_staff_card.dart';
import '../features/admin_dispatch/widgets/assign_driver_dialog.dart';
import '../features/admin_dispatch/services/admin_dispatch_api_service.dart';
import '../features/settlement/widgets/picket_remittance_breakdown.dart';

class PicketStaffQa extends StatefulWidget {
  const PicketStaffQa({super.key});
  @override
  State<PicketStaffQa> createState() => _PicketStaffQaState();
}
class _PicketStaffQaState extends State<PicketStaffQa> {
  bool ready = false;
  int driverId = 1, reassignCalls = 0;
  late AdminDispatchApiService api;
  final detail = <String, dynamic>{
    'bookingNumber': 'TX209912110001', 'status':'DRIVER_ASSIGNED',
    'scheduledPickupAt': '2099-12-11T16:40:00Z', 'serviceType': {'code':'AIRPORT_PICKUP'},
    'route': {'origin': {'nameTh':'สนามบินสุวรรณภูมิ', 'address':'QA BKK'}, 'destination': {'nameTh':'โรงแรม QA', 'address':'QA Pattaya'}},
    'vehicle': {'typeCode':'SEDAN'}, 'passengers': {'adults':2,'children':0,'infants':0},
    'luggage': {'carriers20Inch':1,'carriers24InchPlus':0,'golfBags':0},
    'flight': {'flightNumber':'QA123','scheduledArrivalAt':'2099-12-11T16:00:00Z'},
    'options': {'nameSign':true,'nameSignText':'QA SIGN'},
    'specialRequests': 'QA: Please help with luggage.',
    'activeAssignment': {'driverId':1,'isActive':true,'driverDisplayName':'QA Driver A','driverPhone':'+66800000001','vehicle':{'typeCode':'SEDAN','plateNumber':'QA-A123'}},
    'driverFinancialSummary': {'collectionMode':'DRIVER_COLLECTS','paymentStatus':'UNPAID','currency':'THB',
      'customerTotalAmount':1100,'collectFromCustomerAmount':1100,'commissionAmount':300,'companyCommissionAmount':200,
      'nameSignManagedByAdmin':true,'nameSignStaffAmount':100,'nameSignAdvanceAmount':0,'driverReceiptAmount':800,'driverOperatingIncomeAmount':800},
  };
  @override
  void initState() {
    super.initState();
    api = AdminDispatchApiService(baseUrl:'https://picket-qa.preview.invalid',client:MockClient((request) async {
      dynamic data;
      if (request.method == 'GET') {
        data = [for(final i in [1,2]) {'driverId':i,'displayName':'QA Driver ${i == 1 ? 'A' : 'B'}','phone':'+6680000000$i','eligibilityState':'ACTIVE','assignmentEligible':true,'activeAssignmentCount':0}];
      } else if(request.url.path.endsWith('/reassign-driver')) {
        reassignCalls++;
        data = {'assignmentId':reassignCalls+1};
      } else {return http.Response('{"message":"QA blocked"}',403);}
      return http.Response(jsonEncode({'success':true,'data':data}),200,headers:{'content-type':'application/json'});
    }));
    prepare();
  }
  Future<void> prepare() async {
    final prefs = await SharedPreferences.getInstance();await prefs.setString('admin_access_token','QA_MEMORY_ONLY');
    if(mounted)setState(()=>ready=true);
  }
  Future<void> reassign() async {
    final result = await showAssignDriverDialog(context:context,api:api,isReassign:true,bookingNumber:'TX209912110001',currentDriverId:driverId);
    if(result==null)return;
    await api.reassignDriver('TX209912110001',result.driverId,result.reason!);
    if(!mounted)return;
    setState(() {
      driverId=result.driverId;
      detail['activeAssignment']={'driverId':driverId,'isActive':true,'driverDisplayName':'QA Driver ${driverId==1?'A':'B'}','driverPhone':'+6680000000$driverId','vehicle':{'typeCode':'SEDAN','plateNumber':driverId==1?'QA-A123':'QA-B456'}};
    });
  }
  @override
  Widget build(BuildContext context) => Scaffold(appBar:AppBar(title:const Text('QA · 피켓 직원·기사 전달문 / 운영 데이터 연결 없음')),
    body:SingleChildScrollView(padding:const EdgeInsets.all(16),child:Column(crossAxisAlignment:CrossAxisAlignment.stretch,children:[
      const Text('가상 예약입니다. 복사·기사 재배정은 메모리에서만 처리하며 운영 예약·메시지·정산을 변경하지 않습니다.'),
      FilledButton(onPressed:ready?reassign:null,child:const Text('가상 기사 재배정')),
      Text('가상 재배정 요청: $reassignCalls회'),
      AdminDriverCheckCards(detail:detail),
      const SizedBox(height:20), AdminPicketStaffCard(detail:detail),
      const SizedBox(height:20), const Text('미정산 금액 표시 예시 · 실제 승인 없음'),
      PicketRemittanceBreakdown(item:const {'currency':'THB','companyRemittanceAmount':300,'companyCommissionAmount':200,'picketStaffDueAmount':100}),
    ])));
}
